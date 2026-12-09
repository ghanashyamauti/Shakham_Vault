from datetime import datetime
from typing import List, Dict
from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.database import get_db
from app.models.user import User, UserRole, AccessRequest, EmployeeLead
from app.models.folder import Folder, FolderPermission
from app.models.env_file import EnvFile
from app.schemas.auth import UserOut
from app.schemas.user import (
    AccessRequestCreate,
    ProjectAccessRequestCreate,
    AccessRequestReview,
    AccessRequestOut,
    ProjectSummaryOut,
    AvailableProjectOut,
)
from app.services.auth import get_current_user, require_lead_or_admin, require_admin
from app.services.audit import log_audit_event
from app.services.permissions import check_folder_access

router = APIRouter(prefix="/api/requests", tags=["Access Requests"])


def build_access_request_out(r: AccessRequest) -> AccessRequestOut:
    lead_out = UserOut.model_validate(r.lead)
    emp_out = UserOut.model_validate(r.employee) if r.employee else None
    folder_out = ProjectSummaryOut.model_validate(r.folder) if r.folder else None
    reviewed_by_out = UserOut.model_validate(r.reviewed_by) if r.reviewed_by else None
    return AccessRequestOut(
        id=r.id,
        request_type=r.request_type or "EMPLOYEE",
        lead_id=r.lead_id,
        lead=lead_out,
        employee_id=r.employee_id,
        employee=emp_out,
        folder_id=r.folder_id,
        folder=folder_out,
        requested_access_level=r.requested_access_level,
        granted_access_level=r.granted_access_level,
        status=r.status,
        reason=r.reason,
        rejection_reason=r.rejection_reason,
        created_at=r.created_at,
        reviewed_by_id=r.reviewed_by_id,
        reviewed_by=reviewed_by_out,
        reviewed_at=r.reviewed_at,
    )


@router.get("/projects", response_model=List[AvailableProjectOut])
def get_available_projects_for_request(
    current_user: User = Depends(require_lead_or_admin),
    db: Session = Depends(get_db),
):
    """
    Lists all active top-level main project folders (never subfolders) across all owners
    so a Lead can filter by owner/role and request access to a specific project.
    Returns metadata and access state only — never secret contents or subfolder names.
    """
    root_folders = (
        db.query(Folder)
        .filter(Folder.parent_id.is_(None), Folder.is_deleted == False)
        .order_by(Folder.name.asc())
        .all()
    )

    folder_ids = [f.id for f in root_folders]
    sub_counts: Dict[str, int] = {}
    env_counts: Dict[str, int] = {}
    pending_map: Dict[str, AccessRequest] = {}

    if folder_ids:
        sub_raw = (
            db.query(Folder.parent_id, func.count(Folder.id))
            .filter(Folder.parent_id.in_(folder_ids), Folder.is_deleted == False)
            .group_by(Folder.parent_id)
            .all()
        )
        sub_counts = {str(row[0]): int(row[1]) for row in sub_raw if row[0]}

        env_raw = (
            db.query(EnvFile.folder_id, func.count(EnvFile.id))
            .filter(EnvFile.folder_id.in_(folder_ids), EnvFile.is_deleted == False)
            .group_by(EnvFile.folder_id)
            .all()
        )
        env_counts = {str(row[0]): int(row[1]) for row in env_raw if row[0]}

        pending_reqs = (
            db.query(AccessRequest)
            .filter(
                AccessRequest.lead_id == current_user.id,
                AccessRequest.request_type == "PROJECT",
                AccessRequest.status == "PENDING",
                AccessRequest.folder_id.in_(folder_ids),
            )
            .all()
        )
        pending_map = {r.folder_id: r for r in pending_reqs if r.folder_id}

    results: List[AvailableProjectOut] = []
    for folder in root_folders:
        if not folder.owner:
            continue
        has_access, current_level = check_folder_access(current_user, folder, db)
        pending_req = pending_map.get(folder.id)
        results.append(
            AvailableProjectOut(
                id=folder.id,
                name=folder.name,
                owner=UserOut.model_validate(folder.owner),
                subfolders_count=sub_counts.get(folder.id, 0),
                env_files_count=env_counts.get(folder.id, 0),
                current_access=current_level if has_access else None,
                pending_request_id=pending_req.id if pending_req else None,
                pending_access_level=pending_req.requested_access_level if pending_req else None,
            )
        )

    return results


@router.post("/projects", response_model=AccessRequestOut, status_code=status.HTTP_201_CREATED)
def create_project_access_request(
    payload: ProjectAccessRequestCreate,
    request: Request,
    current_user: User = Depends(require_lead_or_admin),
    db: Session = Depends(get_db),
):
    """
    Lead requests READ or WRITE access to another user's main project folder.
    Request goes to Admin for approval.
    """
    if current_user.role != UserRole.LEAD:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Leads can submit project access requests",
        )

    requested_level = (payload.access_level or "READ").upper()
    if requested_level not in ["READ", "WRITE"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Access level must be READ or WRITE",
        )

    folder = (
        db.query(Folder)
        .filter(Folder.id == payload.folder_id, Folder.is_deleted == False)
        .first()
    )
    if not folder:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project folder not found")

    if folder.parent_id is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only top-level main project folders can be requested",
        )

    has_access, current_level = check_folder_access(current_user, folder, db)
    if has_access:
        if current_level == "OWNER":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You already own this project folder",
            )
        if current_level == "WRITE":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You already have write access to this project folder",
            )
        if current_level == "READ" and requested_level == "READ":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You already have read access to this project folder",
            )

    existing_req = (
        db.query(AccessRequest)
        .filter(
            AccessRequest.request_type == "PROJECT",
            AccessRequest.folder_id == payload.folder_id,
            AccessRequest.lead_id == current_user.id,
            AccessRequest.status == "PENDING",
        )
        .first()
    )
    if existing_req:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A pending access request for this project already exists",
        )

    clean_reason = payload.reason.strip() if payload.reason and payload.reason.strip() else None
    access_req = AccessRequest(
        request_type="PROJECT",
        lead_id=current_user.id,
        folder_id=folder.id,
        requested_access_level=requested_level,
        status="PENDING",
        reason=clean_reason,
    )
    db.add(access_req)
    db.commit()
    db.refresh(access_req)

    log_audit_event(
        db=db,
        actor=current_user,
        action="REQUEST_PROJECT_ACCESS",
        target_type="ACCESS_REQUEST",
        target_id=access_req.id,
        target_name=folder.name,
        details={
            "folder_id": folder.id,
            "folder_name": folder.name,
            "owner_email": folder.owner.email if folder.owner else None,
            "requested_access_level": requested_level,
            "reason": clean_reason,
        },
        ip_address=request.client.host if request.client else None,
    )

    return build_access_request_out(access_req)


@router.post("", response_model=AccessRequestOut, status_code=status.HTTP_201_CREATED)
def create_access_request(
    payload: AccessRequestCreate,
    request: Request,
    current_user: User = Depends(require_lead_or_admin),
    db: Session = Depends(get_db),
):
    """
    Lead requests access to an Employee. Request goes to Admin for approval.
    """
    if current_user.role != UserRole.LEAD:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Leads can submit employee access requests",
        )

    # Check employee exists
    target_emp = db.query(User).filter(User.id == payload.employee_id, User.role == UserRole.EMPLOYEE).first()
    if not target_emp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Employee not found")

    # Check if already assigned
    existing_link = db.query(EmployeeLead).filter(
        EmployeeLead.employee_id == payload.employee_id,
        EmployeeLead.lead_id == current_user.id,
    ).first()
    if existing_link:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You are already assigned to this employee",
        )

    # Check if pending request exists
    existing_req = db.query(AccessRequest).filter(
        AccessRequest.request_type == "EMPLOYEE",
        AccessRequest.employee_id == payload.employee_id,
        AccessRequest.lead_id == current_user.id,
        AccessRequest.status == "PENDING",
    ).first()
    if existing_req:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A pending access request for this employee already exists",
        )

    clean_reason = payload.reason.strip() if payload.reason and payload.reason.strip() else None
    access_req = AccessRequest(
        request_type="EMPLOYEE",
        lead_id=current_user.id,
        employee_id=payload.employee_id,
        status="PENDING",
        reason=clean_reason,
    )
    db.add(access_req)
    db.commit()
    db.refresh(access_req)

    log_audit_event(
        db=db,
        actor=current_user,
        action="REQUEST_ACCESS",
        target_type="ACCESS_REQUEST",
        target_id=access_req.id,
        target_name=target_emp.email,
        details={"reason": clean_reason, "employee_id": target_emp.id},
        ip_address=request.client.host if request.client else None,
    )

    return build_access_request_out(access_req)


@router.get("", response_model=List[AccessRequestOut])
def get_access_requests(
    current_user: User = Depends(require_lead_or_admin),
    db: Session = Depends(get_db),
):
    """
    Returns unified list of Employee & Project access requests:
    - Admin: all requests across the company
    - Lead: requests created by this Lead
    """
    query = db.query(AccessRequest).order_by(AccessRequest.created_at.desc())
    if current_user.role == UserRole.LEAD:
        query = query.filter(AccessRequest.lead_id == current_user.id)

    requests = query.all()
    return [build_access_request_out(r) for r in requests]


@router.post("/{request_id}/review", response_model=AccessRequestOut)
def review_access_request(
    request_id: str,
    review_data: AccessRequestReview,
    request: Request,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """
    Admin reviews (approves/rejects) a Lead's Employee or Project access request.
    """
    access_req = db.query(AccessRequest).filter(AccessRequest.id == request_id).first()
    if not access_req:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Request not found")

    if access_req.status != "PENDING":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This access request has already been reviewed",
        )

    new_status = review_data.status.upper()
    if new_status not in ["APPROVED", "REJECTED"]:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Status must be APPROVED or REJECTED")

    # If REJECTED, rejection_reason is mandatory
    if new_status == "REJECTED":
        if not review_data.rejection_reason or not review_data.rejection_reason.strip():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="A rejection reason is required when rejecting an access request",
            )
        access_req.rejection_reason = review_data.rejection_reason.strip()

    req_type = (access_req.request_type or "EMPLOYEE").upper()

    # If APPROVED, apply the granted assignment or folder permission
    if new_status == "APPROVED":
        if req_type == "PROJECT":
            granted_level = (
                review_data.granted_access_level
                or access_req.requested_access_level
                or "READ"
            ).upper()
            if granted_level not in ["READ", "WRITE"]:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Granted access level must be READ or WRITE",
                )

            folder = (
                db.query(Folder)
                .filter(Folder.id == access_req.folder_id, Folder.is_deleted == False)
                .first()
            )
            if not folder:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Requested project folder no longer exists",
                )

            existing_perm = (
                db.query(FolderPermission)
                .filter(
                    FolderPermission.folder_id == folder.id,
                    FolderPermission.user_id == access_req.lead_id,
                )
                .first()
            )
            if existing_perm:
                existing_perm.access_level = granted_level
                existing_perm.granted_by_id = current_user.id
            else:
                db.add(
                    FolderPermission(
                        folder_id=folder.id,
                        user_id=access_req.lead_id,
                        access_level=granted_level,
                        granted_by_id=current_user.id,
                    )
                )
            access_req.granted_access_level = granted_level
        else:
            existing_link = db.query(EmployeeLead).filter(
                EmployeeLead.employee_id == access_req.employee_id,
                EmployeeLead.lead_id == access_req.lead_id,
            ).first()
            if not existing_link:
                db.add(
                    EmployeeLead(
                        employee_id=access_req.employee_id,
                        lead_id=access_req.lead_id,
                        assigned_by_id=current_user.id,
                    )
                )

    access_req.status = new_status
    access_req.reviewed_by_id = current_user.id
    access_req.reviewed_at = datetime.utcnow()

    db.commit()
    db.refresh(access_req)

    if req_type == "PROJECT":
        audit_action = f"PROJECT_ACCESS_{new_status}"
        target_name = access_req.folder.name if access_req.folder else access_req.folder_id
        audit_details = {
            "lead_email": access_req.lead.email,
            "folder_id": access_req.folder_id,
            "folder_name": access_req.folder.name if access_req.folder else None,
            "owner_email": access_req.folder.owner.email if access_req.folder and access_req.folder.owner else None,
            "requested_access_level": access_req.requested_access_level,
            "granted_access_level": access_req.granted_access_level if new_status == "APPROVED" else None,
            "status": new_status,
            "rejection_reason": access_req.rejection_reason if new_status == "REJECTED" else None,
        }
    else:
        audit_action = f"ACCESS_{new_status}"
        target_name = access_req.employee.email if access_req.employee else access_req.employee_id
        audit_details = {
            "lead_email": access_req.lead.email,
            "employee_email": access_req.employee.email if access_req.employee else None,
            "status": new_status,
            "rejection_reason": access_req.rejection_reason if new_status == "REJECTED" else None,
        }

    log_audit_event(
        db=db,
        actor=current_user,
        action=audit_action,
        target_type="ACCESS_REQUEST",
        target_id=access_req.id,
        target_name=target_name,
        details=audit_details,
        ip_address=request.client.host if request.client else None,
    )

    return build_access_request_out(access_req)
