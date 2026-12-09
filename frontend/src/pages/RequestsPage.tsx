import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { requestsApi, usersApi } from '../services/api';
import { AccessRequest, EmployeeWithLeads } from '../types';
import { GitPullRequest, FolderGit2, Check, X, Clock, ShieldAlert } from 'lucide-react';
import { RequestAccessModal } from '../components/Modals/RequestAccessModal';
import { RequestProjectModal } from '../components/Modals/RequestProjectModal';
import { RejectAccessModal } from '../components/Modals/RejectAccessModal';

export const RequestsPage: React.FC = () => {
  const { user: currentUser } = useAuth();
  const { toast } = useToast();
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'EMPLOYEE' | 'PROJECT'>('ALL');
  const [approvalAccessOverrides, setApprovalAccessOverrides] = useState<Record<string, 'READ' | 'WRITE'>>({});

  // Lead request modals & available employees
  const [isRequestModalOpen, setIsRequestModalOpen] = useState<boolean>(false);
  const [isProjectRequestModalOpen, setIsProjectRequestModalOpen] = useState<boolean>(false);
  const [users, setUsers] = useState<EmployeeWithLeads[]>([]);

  // Admin rejection modal
  const [selectedRejectRequest, setSelectedRejectRequest] = useState<AccessRequest | null>(null);

  useEffect(() => {
    loadRequests();
    if (currentUser?.role === 'LEAD') {
      loadUsers();
    }
  }, [currentUser]);

  const loadRequests = async () => {
    setLoading(true);
    try {
      const data = await requestsApi.getRequests();
      setRequests(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const loadUsers = async () => {
    try {
      const data = await usersApi.getUsers();
      setUsers(data);
    } catch (err) {
      console.error(err);
    }
  };

  const handleReview = async (
    req: AccessRequest,
    status: 'APPROVED' | 'REJECTED',
    rejectionReason?: string
  ) => {
    setActionLoading(req.id);
    const isProject = req.request_type === 'PROJECT';
    const grantedLevel =
      isProject && status === 'APPROVED'
        ? approvalAccessOverrides[req.id] || req.requested_access_level || 'READ'
        : undefined;

    try {
      await requestsApi.reviewRequest(req.id, status, rejectionReason, grantedLevel);
      await loadRequests();
      if (status === 'APPROVED') {
        toast.success(
          isProject
            ? `Project access approved (${grantedLevel})! Lead can now access this project.`
            : 'Access request approved! Employee is now assigned to the team.'
        );
      } else {
        toast.success('Access request rejected and reason communicated.');
      }
    } catch (err: any) {
      console.error(err);
      toast.error(err.response?.data?.detail || 'Failed to update request');
    } finally {
      setActionLoading(null);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'APPROVED':
        return 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 font-bold';
      case 'REJECTED':
        return 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800 font-bold';
      default:
        return 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800 font-bold';
    }
  };

  const getAccessBadge = (level?: string | null) => {
    if (level === 'WRITE') {
      return 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
    }
    return 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800';
  };

  const unassignedEmployeesForLead = users.filter(
    (u) =>
      u.role === 'EMPLOYEE' &&
      !u.leads?.some((lead) => lead.id === currentUser?.id)
  );

  const filteredRequests = requests.filter((req) => {
    const reqType = req.request_type || 'EMPLOYEE';
    return typeFilter === 'ALL' || reqType === typeFilter;
  });

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-[#0b0f17] p-4 sm:p-6 lg:p-8 select-none">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center space-x-2">
              <GitPullRequest className="w-5 h-5 text-amber-500" />
              <span>Lead Access Requests</span>
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {currentUser?.role === 'ADMIN'
                ? 'Review and approve Lead requests to manage employees or access projects'
                : 'Track status of your employee & project access requests'}
            </p>
          </div>

          {currentUser?.role === 'LEAD' && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setIsProjectRequestModalOpen(true)}
                className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 transition-colors shadow-xs"
              >
                <FolderGit2 className="w-3.5 h-3.5" />
                <span>Request Project</span>
              </button>

              <button
                onClick={() => setIsRequestModalOpen(true)}
                className="btn-primary flex items-center space-x-1.5 px-3.5 py-1.5 text-xs font-semibold shadow-md"
              >
                <GitPullRequest className="w-3.5 h-3.5" />
                <span>Request Employee</span>
              </button>
            </div>
          )}
        </div>

        {/* Type Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center space-x-1 bg-white dark:bg-[#121824] p-1 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
            {([
              { id: 'ALL', label: `All (${requests.length})` },
              {
                id: 'EMPLOYEE',
                label: `Employee (${requests.filter((r) => (r.request_type || 'EMPLOYEE') === 'EMPLOYEE').length})`,
              },
              {
                id: 'PROJECT',
                label: `Project (${requests.filter((r) => r.request_type === 'PROJECT').length})`,
              },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setTypeFilter(tab.id)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                  typeFilter === tab.id
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Requests List */}
        <div className="space-y-3">
          {loading ? (
            <div className="py-16 text-center text-xs text-slate-400">Loading requests...</div>
          ) : filteredRequests.length === 0 ? (
            <div className="py-16 text-center text-xs text-slate-400 bg-white dark:bg-[#121824] border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col items-center justify-center space-y-3">
              <p>No access requests recorded.</p>
              {currentUser?.role === 'LEAD' && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    onClick={() => setIsProjectRequestModalOpen(true)}
                    className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800"
                  >
                    <FolderGit2 className="w-3.5 h-3.5" />
                    <span>Request a Project</span>
                  </button>
                  <button
                    onClick={() => setIsRequestModalOpen(true)}
                    className="btn-primary inline-flex items-center space-x-1.5 px-3 py-1.5 text-xs font-semibold"
                  >
                    <GitPullRequest className="w-3.5 h-3.5" />
                    <span>Request an Employee</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            filteredRequests.map((req) => {
              const isProject = req.request_type === 'PROJECT';
              const selectedGrantLevel =
                approvalAccessOverrides[req.id] || req.requested_access_level || 'READ';

              return (
                <div
                  key={req.id}
                  className="bg-white dark:bg-[#121824] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 rounded-xl shadow-xs space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center space-x-3">
                      <div
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                          isProject
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300'
                            : 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {isProject ? (
                          <FolderGit2 className="w-4 h-4" />
                        ) : (
                          <GitPullRequest className="w-4 h-4" />
                        )}
                      </div>

                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-[9px] font-mono uppercase px-2 py-0.2 rounded-full border font-bold ${
                              isProject
                                ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {isProject ? 'PROJECT' : 'EMPLOYEE'}
                          </span>

                          {isProject ? (
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              Lead{' '}
                              <strong className="text-indigo-600 dark:text-indigo-400">
                                {req.lead?.full_name}
                              </strong>{' '}
                              requested access to project{' '}
                              <strong className="text-emerald-600 dark:text-emerald-400">
                                {req.folder?.name || 'Project Folder'}
                              </strong>
                            </span>
                          ) : (
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              Lead{' '}
                              <strong className="text-indigo-600 dark:text-indigo-400">
                                {req.lead?.full_name}
                              </strong>{' '}
                              requested access to{' '}
                              <strong className="text-violet-600 dark:text-violet-400">
                                {req.employee?.full_name}
                              </strong>
                            </span>
                          )}

                          {isProject && req.requested_access_level && (
                            <span
                              className={`text-[9px] font-mono uppercase px-2 py-0.2 rounded-full border font-bold ${getAccessBadge(
                                req.status === 'APPROVED' && req.granted_access_level
                                  ? req.granted_access_level
                                  : req.requested_access_level
                              )}`}
                            >
                              {req.status === 'APPROVED' && req.granted_access_level
                                ? `GRANTED: ${req.granted_access_level}`
                                : `LEVEL: ${req.requested_access_level}`}
                            </span>
                          )}

                          <span
                            className={`text-[9px] font-mono uppercase px-2 py-0.2 rounded-full border ${getStatusBadge(
                              req.status
                            )}`}
                          >
                            {req.status}
                          </span>
                        </div>

                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {isProject ? (
                            <>
                              {req.lead?.email} ➔ Owner: {req.folder?.owner?.full_name || 'Unknown'} (
                              {req.folder?.owner?.role || 'USER'} • {req.folder?.owner?.email || ''}) •{' '}
                              {new Date(req.created_at).toLocaleString()}
                            </>
                          ) : (
                            <>
                              {req.lead?.email} ➔ {req.employee?.email} •{' '}
                              {new Date(req.created_at).toLocaleString()}
                            </>
                          )}
                        </p>
                      </div>
                    </div>

                    {currentUser?.role === 'ADMIN' && req.status === 'PENDING' && (
                      <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                        {isProject && (
                          <select
                            value={selectedGrantLevel}
                            onChange={(e) =>
                              setApprovalAccessOverrides((prev) => ({
                                ...prev,
                                [req.id]: e.target.value as 'READ' | 'WRITE',
                              }))
                            }
                            title="Select permission level to grant on approval"
                            className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
                          >
                            <option value="READ">Grant READ</option>
                            <option value="WRITE">Grant WRITE</option>
                          </select>
                        )}

                        <button
                          disabled={actionLoading === req.id}
                          onClick={() => handleReview(req, 'APPROVED')}
                          className="btn-primary flex items-center space-x-1 px-3.5 py-1.5 text-xs font-bold text-white shadow-md transition-all disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>

                        <button
                          disabled={actionLoading === req.id}
                          onClick={() => setSelectedRejectRequest(req)}
                          className="flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 transition-colors disabled:opacity-50"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {req.reason && (
                    <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
                      <span className="text-slate-500 dark:text-slate-400 font-bold">
                        {isProject ? 'Justification: ' : 'Project Justification: '}
                      </span>
                      {req.reason}
                    </div>
                  )}

                  {req.status === 'REJECTED' && req.rejection_reason && (
                    <div className="p-3 rounded-xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-xs space-y-1">
                      <div className="flex items-center space-x-1.5 text-rose-700 dark:text-rose-400 font-bold">
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        <span>Rejection Reason from Admin:</span>
                      </div>
                      <p className="text-rose-900 dark:text-rose-200 pl-5 font-medium leading-relaxed">
                        {req.rejection_reason}
                      </p>
                    </div>
                  )}

                  {req.reviewed_by && (
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center space-x-1 border-t border-slate-100 dark:border-slate-800 pt-2">
                      <Clock className="w-3 h-3 text-slate-400" />
                      <span>
                        Reviewed by {req.reviewed_by.full_name} ({req.reviewed_by.email}) on{' '}
                        {req.reviewed_at ? new Date(req.reviewed_at).toLocaleString() : ''}
                      </span>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Modal for Lead to request employee access */}
        <RequestAccessModal
          isOpen={isRequestModalOpen}
          onClose={() => setIsRequestModalOpen(false)}
          availableEmployees={unassignedEmployeesForLead}
          onRequestSubmitted={() => {
            loadRequests();
            loadUsers();
          }}
        />

        {/* Modal for Lead to request main project folder access */}
        <RequestProjectModal
          isOpen={isProjectRequestModalOpen}
          onClose={() => setIsProjectRequestModalOpen(false)}
          onRequestSubmitted={() => {
            loadRequests();
          }}
        />

        {/* Modal for Admin to reject request with mandatory reason */}
        <RejectAccessModal
          isOpen={!!selectedRejectRequest}
          onClose={() => setSelectedRejectRequest(null)}
          request={selectedRejectRequest}
          onConfirm={async (reason) => {
            if (selectedRejectRequest) {
              await handleReview(selectedRejectRequest, 'REJECTED', reason);
            }
          }}
        />
      </div>
    </div>
  );
};
