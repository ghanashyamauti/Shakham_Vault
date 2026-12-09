from datetime import datetime
from typing import Optional, List
from pydantic import BaseModel, EmailStr, field_validator
from app.schemas.auth import UserOut

class UserCreate(BaseModel):
    email: EmailStr
    full_name: str
    password: str
    role: str  # ADMIN, LEAD, EMPLOYEE
    lead_ids: Optional[List[str]] = []  # Mandatory when Admin creates EMPLOYEE

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, v: str) -> str:
        if not v or len(v.strip()) < 8:
            raise ValueError("Password must be at least 8 characters long")
        return v

class ProfileUpdate(BaseModel):
    full_name: str

class PasswordChange(BaseModel):
    current_password: str
    new_password: str

class AdminPasswordReset(BaseModel):
    new_password: str

    @field_validator("new_password")
    @classmethod
    def validate_reset_password(cls, v: str) -> str:
        if not v or len(v.strip()) < 8:
            raise ValueError("Password must be at least 8 characters long")
        return v

class UserUpdate(BaseModel):
    full_name: Optional[str] = None
    email: Optional[EmailStr] = None
    is_active: Optional[bool] = None
    role: Optional[str] = None
    password: Optional[str] = None

class AssignLeadsRequest(BaseModel):
    employee_id: str
    lead_ids: List[str]

class ProjectSummaryOut(BaseModel):
    id: str
    name: str
    owner_id: str
    owner: Optional[UserOut] = None

    class Config:
        from_attributes = True

class AvailableProjectOut(BaseModel):
    id: str
    name: str
    owner: UserOut
    subfolders_count: int = 0
    env_files_count: int = 0
    current_access: Optional[str] = None  # OWNER, WRITE, READ, or None
    pending_request_id: Optional[str] = None
    pending_access_level: Optional[str] = None

class AccessRequestCreate(BaseModel):
    employee_id: str
    reason: Optional[str] = None

class ProjectAccessRequestCreate(BaseModel):
    folder_id: str
    access_level: str = "READ"  # READ or WRITE
    reason: Optional[str] = None

class AccessRequestReview(BaseModel):
    status: str  # APPROVED or REJECTED
    rejection_reason: Optional[str] = None
    granted_access_level: Optional[str] = None  # READ or WRITE for PROJECT requests

class AccessRequestOut(BaseModel):
    id: str
    request_type: str = "EMPLOYEE"  # EMPLOYEE or PROJECT
    lead_id: str
    lead: UserOut
    employee_id: Optional[str] = None
    employee: Optional[UserOut] = None
    folder_id: Optional[str] = None
    folder: Optional[ProjectSummaryOut] = None
    requested_access_level: Optional[str] = None
    granted_access_level: Optional[str] = None
    status: str
    reason: Optional[str] = None
    rejection_reason: Optional[str] = None
    created_at: datetime
    reviewed_by_id: Optional[str] = None
    reviewed_by: Optional[UserOut] = None
    reviewed_at: Optional[datetime] = None

    class Config:
        from_attributes = True

class EmployeeWithLeadsOut(UserOut):
    leads: List[UserOut] = []
