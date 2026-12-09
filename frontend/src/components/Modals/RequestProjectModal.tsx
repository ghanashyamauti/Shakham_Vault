import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { FolderGit2, X, Send, Search, Eye, Edit3, Check, Clock, ShieldCheck } from 'lucide-react';
import { requestsApi } from '../../services/api';
import { AvailableProject, User, UserRole } from '../../types';
import { useToast } from '../../context/ToastContext';

interface RequestProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRequestSubmitted: () => void;
}

export const RequestProjectModal: React.FC<RequestProjectModalProps> = ({
  isOpen,
  onClose,
  onRequestSubmitted,
}) => {
  const { toast } = useToast();
  const [projects, setProjects] = useState<AvailableProject[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  // Filters: Role + Owner + Search
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [ownerFilter, setOwnerFilter] = useState<string>('ALL');
  const [search, setSearch] = useState<string>('');

  // Form selection state
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [accessLevel, setAccessLevel] = useState<'READ' | 'WRITE'>('READ');
  const [reason, setReason] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setSearch('');
      setRoleFilter('ALL');
      setOwnerFilter('ALL');
      setSelectedFolderId('');
      setAccessLevel('READ');
      setReason('');
      loadProjects();
    }
  }, [isOpen]);

  const loadProjects = async () => {
    setLoading(true);
    try {
      const data = await requestsApi.getAvailableProjects();
      setProjects(data);
    } catch (err: any) {
      console.error(err);
      toast.error(err.response?.data?.detail || 'Failed to load main project folders');
    } finally {
      setLoading(false);
    }
  };

  // Unique owners filtered by selected Role
  const availableOwners = useMemo(() => {
    const map = new Map<string, User>();
    projects.forEach((p) => {
      if (roleFilter === 'ALL' || p.owner.role === roleFilter) {
        if (!map.has(p.owner.id)) {
          map.set(p.owner.id, p.owner);
        }
      }
    });
    return Array.from(map.values()).sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [projects, roleFilter]);

  // Reset ownerFilter if current owner is outside the selected role filter
  useEffect(() => {
    if (ownerFilter !== 'ALL' && !availableOwners.some((o) => o.id === ownerFilter)) {
      setOwnerFilter('ALL');
    }
  }, [availableOwners, ownerFilter]);

  const filteredProjects = useMemo(() => {
    const q = search.toLowerCase().trim();
    return projects.filter((p) => {
      if (roleFilter !== 'ALL' && p.owner.role !== roleFilter) return false;
      if (ownerFilter !== 'ALL' && p.owner.id !== ownerFilter) return false;
      if (q) {
        const matchesName = p.name.toLowerCase().includes(q);
        const matchesOwner =
          p.owner.full_name.toLowerCase().includes(q) ||
          p.owner.email.toLowerCase().includes(q);
        if (!matchesName && !matchesOwner) return false;
      }
      return true;
    });
  }, [projects, roleFilter, ownerFilter, search]);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedFolderId) || null,
    [projects, selectedFolderId]
  );

  // Auto-select WRITE when upgrading a READ-only project
  useEffect(() => {
    if (selectedProject?.current_access === 'READ') {
      setAccessLevel('WRITE');
    }
  }, [selectedProject]);

  if (!isOpen) return null;

  const isRequestable = (p: AvailableProject): boolean => {
    if (p.pending_request_id) return false;
    if (p.current_access === 'OWNER' || p.current_access === 'WRITE') return false;
    return true;
  };

  const getRoleBadge = (role: string) => {
    switch (role) {
      case 'ADMIN':
        return 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800';
      case 'LEAD':
        return 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800';
      default:
        return 'bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject || !isRequestable(selectedProject)) {
      toast.error('Please select an eligible project folder');
      return;
    }

    setSubmitting(true);
    try {
      await requestsApi.createProjectRequest(
        selectedProject.id,
        accessLevel,
        reason.trim() || undefined
      );
      toast.success(`Requested ${accessLevel} access to "${selectedProject.name}"!`);
      onRequestSubmitted();
      onClose();
    } catch (err: any) {
      console.error(err);
      toast.error(err.response?.data?.detail || 'Failed to submit project access request');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-slate-950/70 backdrop-blur-sm p-3 sm:p-4 select-none">
      <div className="flex min-h-full items-center justify-center">
        <div className="relative w-full max-w-2xl my-6 sm:my-8 bg-white dark:bg-[#111726] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 shrink-0">
            <div className="flex items-center space-x-3">
              <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                <FolderGit2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Request Project Access
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Select a main project folder (includes its subfolders upon Admin approval)
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
            {/* Filters Toolbar: Whose project do you want? */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Filter by Owner <span className="text-slate-400 font-normal">(Whose project?)</span>
                </label>

                <div className="flex items-center space-x-1 bg-slate-100 dark:bg-slate-900 p-0.5 rounded-lg border border-slate-200 dark:border-slate-800">
                  {(['ALL', 'ADMIN', 'LEAD', 'EMPLOYEE'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRoleFilter(r)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all ${
                        roleFilter === r
                          ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs'
                          : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {r === 'ALL' ? 'All Roles' : r}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {/* Specific Owner Dropdown */}
                <select
                  value={ownerFilter}
                  onChange={(e) => setOwnerFilter(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 font-semibold focus:outline-none focus:border-indigo-500"
                >
                  <option value="ALL">All Owners ({availableOwners.length})</option>
                  {availableOwners.map((owner) => (
                    <option key={owner.id} value={owner.id}>
                      {owner.full_name} ({owner.role}) — {owner.email}
                    </option>
                  ))}
                </select>

                {/* Search Box */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search project folder or owner..."
                    className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            </div>

            {/* Main Folders Directory */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Select Main Project Folder <span className="text-rose-500">*</span>
                </label>
                <span className="text-[11px] font-mono text-slate-400">
                  {filteredProjects.length} {filteredProjects.length === 1 ? 'project' : 'projects'}
                </span>
              </div>

              <div className="max-h-56 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl p-2 space-y-1.5 bg-slate-50/50 dark:bg-slate-900/40">
                {loading ? (
                  <div className="py-10 text-center text-xs text-slate-400">
                    Loading main project folders...
                  </div>
                ) : filteredProjects.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-400">
                    No main project folders match the current filters.
                  </div>
                ) : (
                  filteredProjects.map((project) => {
                    const eligible = isRequestable(project);
                    const isSelected = selectedFolderId === project.id;

                    return (
                      <div
                        key={project.id}
                        onClick={() => {
                          if (eligible) setSelectedFolderId(project.id);
                        }}
                        className={`flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl border transition-all ${
                          !eligible
                            ? 'opacity-65 cursor-not-allowed bg-white/60 dark:bg-slate-900/30 border-slate-200/70 dark:border-slate-800/70'
                            : isSelected
                            ? 'cursor-pointer bg-indigo-50/90 dark:bg-indigo-950/50 border-indigo-400 dark:border-indigo-600 shadow-xs'
                            : 'cursor-pointer bg-white dark:bg-[#121824] border-slate-200/80 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700'
                        }`}
                      >
                        <div className="flex items-center space-x-2.5 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'bg-indigo-600 text-white'
                                : 'bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border border-amber-200/70 dark:border-amber-800/60'
                            }`}
                          >
                            {isSelected ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <FolderGit2 className="w-3.5 h-3.5" />
                            )}
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center space-x-2">
                              <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                {project.name}
                              </span>
                              <span className="text-[10px] font-mono text-slate-400 shrink-0">
                                {project.subfolders_count} subfolders • {project.env_files_count} files
                              </span>
                            </div>
                            <div className="flex items-center space-x-1.5 mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              <span>Owner:</span>
                              <span className="font-semibold text-slate-700 dark:text-slate-300">
                                {project.owner.full_name}
                              </span>
                              <span
                                className={`text-[9px] font-mono uppercase px-1.5 py-0.2 rounded-full border font-bold ${getRoleBadge(
                                  project.owner.role
                                )}`}
                              >
                                {project.owner.role}
                              </span>
                              <span className="font-mono text-[10px] text-slate-400 hidden sm:inline">
                                ({project.owner.email})
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Status / Eligibility Badge */}
                        <div className="shrink-0">
                          {project.pending_request_id ? (
                            <span className="inline-flex items-center space-x-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                              <Clock className="w-3 h-3" />
                              <span>PENDING ({project.pending_access_level})</span>
                            </span>
                          ) : project.current_access === 'OWNER' ? (
                            <span className="inline-flex items-center space-x-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                              <ShieldCheck className="w-3 h-3" />
                              <span>OWNER</span>
                            </span>
                          ) : project.current_access === 'WRITE' ? (
                            <span className="inline-flex items-center space-x-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                              <Check className="w-3 h-3" />
                              <span>HAVE WRITE</span>
                            </span>
                          ) : project.current_access === 'READ' ? (
                            <span className="inline-flex items-center space-x-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                              <Eye className="w-3 h-3" />
                              <span>HAVE READ (UPGRADE TO WRITE)</span>
                            </span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Requested Access Level */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Requested Access Level <span className="text-rose-500">*</span>
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={selectedProject?.current_access === 'READ'}
                  onClick={() => setAccessLevel('READ')}
                  className={`flex items-center space-x-2.5 p-2.5 rounded-xl border text-left transition-all disabled:opacity-45 disabled:cursor-not-allowed ${
                    accessLevel === 'READ'
                      ? 'bg-blue-50/80 dark:bg-blue-950/40 border-blue-400 dark:border-blue-600 text-blue-900 dark:text-blue-200'
                      : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Eye className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <div>
                    <p className="text-xs font-bold">Read Only (READ)</p>
                    <p className="text-[10px] opacity-80">View secrets, history & diffs</p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setAccessLevel('WRITE')}
                  className={`flex items-center space-x-2.5 p-2.5 rounded-xl border text-left transition-all ${
                    accessLevel === 'WRITE'
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-600 text-emerald-900 dark:text-emerald-200'
                      : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Edit3 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div>
                    <p className="text-xs font-bold">Read & Write (WRITE)</p>
                    <p className="text-[10px] opacity-80">View, edit, create & commit</p>
                  </div>
                </button>
              </div>
            </div>

            {/* Justification */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Project Justification / Reason (Optional)
              </label>
              <textarea
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Need production environment variables to integrate payment service webhook"
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-indigo-500 resize-none"
              />
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end space-x-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !selectedProject || !isRequestable(selectedProject)}
                className="btn-primary flex items-center space-x-1.5 px-4 py-1.5 rounded-xl text-xs font-bold text-white transition-all disabled:opacity-50 shadow-md"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{submitting ? 'Submitting...' : 'Send Project Request to Admin'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>,
    document.body
  );
};
