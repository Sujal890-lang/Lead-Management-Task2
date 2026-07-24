// ==========================================================================
// HEROLEADS CLIENT APPLICATION LOGIC (SPA)
// ==========================================================================

const API_BASE = '/api';

// Application State Store
const state = {
    token: localStorage.getItem('token') || null,
    user: null, // { id, username, role, name }
    usersList: [], // Active team members
    leads: [], // Leads loaded on the dashboard
    selectedLead: null, // Current lead opened in modal
    activeTab: 'pipeline-tab',
    
    // Directory pagination and filters
    filters: {
        q: '',
        status: '',
        assigned_to: '',
        page: 1,
        limit: 8
    }
};

// ==========================================================================
// TOAST COMPONENT
// ==========================================================================
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type} animate-slide-left`;
    
    let icon = 'fa-circle-info';
    if (type === 'success') icon = 'fa-circle-check';
    if (type === 'error') icon = 'fa-circle-xmark';
    
    toast.innerHTML = `
        <i class="fa-solid ${icon}"></i>
        <span>${message}</span>
    `;
    
    container.appendChild(toast);
    
    // Remove toast after 4s
    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 200);
    }, 4000);
}

// ==========================================================================
// API HELPER WRAPPER
// ==========================================================================
async function apiCall(endpoint, method = 'GET', body = null) {
    const headers = {
        'Content-Type': 'application/json'
    };
    
    if (state.token) {
        headers['Authorization'] = `Bearer ${state.token}`;
    }
    
    const config = {
        method,
        headers
    };
    
    if (body) {
        config.body = JSON.stringify(body);
    }
    
    try {
        const response = await fetch(`${API_BASE}${endpoint}`, config);
        const data = await response.json();
        
        if (!response.ok) {
            throw new Error(data.error || 'Something went wrong');
        }
        
        return data;
    } catch (err) {
        console.error(`API Call failed to ${endpoint}:`, err);
        throw err;
    }
}

// ==========================================================================
// ROUTER & NAVIGATION
// ==========================================================================
function initRouter() {
    window.addEventListener('hashchange', handleRoute);
    handleRoute();
}

async function handleRoute() {
    const hash = window.location.hash || '#home';
    
    // Hide all sections first
    document.querySelectorAll('.app-section').forEach(sec => sec.classList.add('hidden'));
    
    if (hash === '#login') {
        if (state.token && !state.user) {
            // Verify existing token
            try {
                const response = await apiCall('/auth/me');
                state.user = response.user;
                window.location.hash = '#portal';
                return;
            } catch (e) {
                logout();
            }
        } else if (state.user) {
            window.location.hash = '#portal';
            return;
        }
        document.getElementById('login-section').classList.remove('hidden');
    } else if (hash.startsWith('#portal')) {
        if (!state.token) {
            window.location.hash = '#login';
            return;
        }
        
        if (!state.user) {
            try {
                const response = await apiCall('/auth/me');
                state.user = response.user;
            } catch (e) {
                logout();
                return;
            }
        }
        
        setupWorkspace();
        document.getElementById('portal-section').classList.remove('hidden');
    } else if (hash === '#report') {
        // Architecture Report section routing
        document.getElementById('report-section').classList.remove('hidden');
        initReportView();
    } else {
        // Default: public landing form
        document.getElementById('public-section').classList.remove('hidden');
    }
}

function logout() {
    state.token = null;
    state.user = null;
    localStorage.removeItem('token');
    window.location.hash = '#home';
    showToast('Signed out successfully', 'info');
}

// ==========================================================================
// PORTAL WORKSPACE CONTROLLER
// ==========================================================================
async function setupWorkspace() {
    // Populate user profile info in sidebar
    document.getElementById('user-name').innerText = state.user.name;
    
    const roleBadge = document.getElementById('user-role-badge');
    roleBadge.innerText = state.user.role;
    roleBadge.className = `badge badge-role-${state.user.role}`;
    
    // Initials for avatar
    const initials = state.user.name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();
    document.getElementById('user-avatar-initials').innerText = initials;
    
    // Enforce Client-Side RBAC visibility (hide admin tabs/elements for members)
    if (state.user.role === 'admin') {
        document.querySelectorAll('.admin-only').forEach(el => el.classList.remove('hidden'));
    } else {
        document.querySelectorAll('.admin-only').forEach(el => el.classList.add('hidden'));
        // If logged in as member and was on admin tab, switch to default
        if (state.activeTab === 'users-tab') {
            switchTab('pipeline-tab');
        }
    }
    
    try {
        // Load global resources
        await loadUsersList();
        
        // Sync active view
        refreshActiveTab();
    } catch (err) {
        showToast('Error syncing workspace data', 'error');
    }
}

async function loadUsersList() {
    try {
        state.usersList = await apiCall('/users');
        
        // Populate Directory Assignee Filter Dropdown
        const filterAssignee = document.getElementById('filter-assignee');
        // Clear except first two options (All, Unassigned)
        filterAssignee.innerHTML = `
            <option value="">All Team Members</option>
            <option value="unassigned">Unassigned</option>
        `;
        
        // Populate modal details assignee selection dropdown
        const modalAssignee = document.getElementById('modal-assignee-select');
        modalAssignee.innerHTML = `<option value="">Unassigned</option>`;
        
        state.usersList.forEach(u => {
            // Directory filter
            const opt1 = document.createElement('option');
            opt1.value = u.id;
            opt1.innerText = u.name;
            filterAssignee.appendChild(opt1);
            
            // Modal dropdown
            const opt2 = document.createElement('option');
            opt2.value = u.id;
            opt2.innerText = u.name;
            modalAssignee.appendChild(opt2);
        });
    } catch (err) {
        console.error('Failed to load users:', err);
    }
}

function switchTab(tabId) {
    state.activeTab = tabId;
    
    // Highlight nav
    document.querySelectorAll('.sidebar-nav .nav-item').forEach(btn => {
        if (btn.dataset.tab === tabId) {
            btn.classList.add('active');
        } else {
            btn.classList.remove('active');
        }
    });
    
    // Toggle content
    document.querySelectorAll('.portal-main .tab-content').forEach(pane => {
        if (pane.id === tabId) {
            pane.classList.remove('hidden');
        } else {
            pane.classList.add('hidden');
        }
    });
    
    refreshActiveTab();
}

function refreshActiveTab() {
    if (state.activeTab === 'pipeline-tab') {
        loadPipelineBoard();
    } else if (state.activeTab === 'table-tab') {
        loadLeadsDirectory();
    } else if (state.activeTab === 'users-tab') {
        loadUsersTable();
    }
}

// ==========================================================================
// TAB 1: KANBAN PIPELINE BOARD
// ==========================================================================
async function loadPipelineBoard() {
    try {
        // Query pipeline (fetch all active leads without limit for kanban)
        const response = await apiCall('/leads?limit=500');
        const leads = response.data;
        
        // Group leads by status
        const columns = {
            new: [],
            contacted: [],
            in_progress: [],
            won: [],
            lost: []
        };
        
        leads.forEach(l => {
            if (columns[l.status] !== undefined) {
                columns[l.status].push(l);
            }
        });
        
        // Render columns
        Object.keys(columns).forEach(status => {
            const container = document.getElementById(`cards-${status}`);
            const countBadge = document.getElementById(`count-${status}`);
            
            countBadge.innerText = columns[status].length;
            container.innerHTML = '';
            
            if (columns[status].length === 0) {
                container.innerHTML = `
                    <div class="empty-column-placeholder" style="text-align:center; padding: 24px 0; color: var(--text-dim); font-size: 0.8rem; border: 1px dashed var(--border-color); border-radius: 8px;">
                        No Leads
                    </div>
                `;
                return;
            }
            
            columns[status].forEach(lead => {
                const card = document.createElement('div');
                card.className = 'lead-card animate-scale-up';
                card.innerHTML = `
                    <h4>${escapeHTML(lead.name)}</h4>
                    <p class="lead-company">${escapeHTML(lead.company || 'Individual')}</p>
                    <div class="lead-card-footer">
                        <span><i class="fa-solid fa-earth-americas"></i> ${escapeHTML(lead.source)}</span>
                        <span class="assignee-text">
                            <i class="fa-regular fa-user"></i> ${escapeHTML(lead.assignee_name || 'Unassigned')}
                        </span>
                    </div>
                `;
                card.addEventListener('click', () => openLeadModal(lead.id));
                container.appendChild(card);
            });
        });
    } catch (err) {
        showToast('Failed to sync pipeline', 'error');
    }
}

// ==========================================================================
// TAB 2: LEADS DIRECTORY (TABLE & PAGINATION)
// ==========================================================================
async function loadLeadsDirectory() {
    try {
        // Construct query parameters
        let params = [];
        params.push(`page=${state.filters.page}`);
        params.push(`limit=${state.filters.limit}`);
        
        if (state.filters.q) params.push(`q=${encodeURIComponent(state.filters.q)}`);
        if (state.filters.status) params.push(`status=${state.filters.status}`);
        if (state.filters.assigned_to) params.push(`assigned_to=${state.filters.assigned_to}`);
        
        const endpoint = `/leads?${params.join('&')}`;
        const response = await apiCall(endpoint);
        
        state.leads = response.data;
        state.totalPages = response.pagination.totalPages;
        
        // Render Table Body
        const tbody = document.getElementById('leads-table-body');
        tbody.innerHTML = '';
        
        if (state.leads.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="8" style="text-align: center; color: var(--text-muted); padding: 40px;">
                        <i class="fa-solid fa-folder-open" style="font-size: 2rem; margin-bottom: 12px; color: var(--text-dim);"></i>
                        <p>No matching lead entries found.</p>
                    </td>
                </tr>
            `;
            document.getElementById('btn-prev-page').disabled = true;
            document.getElementById('btn-next-page').disabled = true;
            document.getElementById('pagination-info-text').innerText = 'Showing 0 of 0 leads';
            return;
        }
        
        state.leads.forEach(l => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>
                    <h5>${escapeHTML(l.name)}</h5>
                </td>
                <td>${escapeHTML(l.company || '—')}</td>
                <td>
                    <p><i class="fa-regular fa-envelope"></i> ${escapeHTML(l.email)}</p>
                    ${l.phone ? `<p><i class="fa-solid fa-phone"></i> ${escapeHTML(l.phone)}</p>` : ''}
                </td>
                <td><span class="badge badge-secondary" style="background: rgba(255,255,255,0.04); font-size: 0.7rem;">${escapeHTML(l.source)}</span></td>
                <td><span class="badge badge-status-${l.status}">${escapeHTML(l.status.replace('_', ' '))}</span></td>
                <td><span class="assignee-cell"><i class="fa-regular fa-user"></i> ${escapeHTML(l.assignee_name || 'Unassigned')}</span></td>
                <td>${formatDate(l.created_at)}</td>
                <td class="actions-col">
                    <button class="btn btn-icon btn-action-view" title="Open lead file"><i class="fa-solid fa-folder-open"></i></button>
                </td>
            `;
            
            tr.querySelector('.btn-action-view').addEventListener('click', () => openLeadModal(l.id));
            tbody.appendChild(tr);
        });
        
        // Update pagination UI
        document.getElementById('current-page-num').innerText = state.filters.page;
        document.getElementById('btn-prev-page').disabled = state.filters.page <= 1;
        document.getElementById('btn-next-page').disabled = state.filters.page >= state.totalPages;
        
        const start = (state.filters.page - 1) * state.filters.limit + 1;
        const end = Math.min(start + state.leads.length - 1, response.pagination.total);
        document.getElementById('pagination-info-text').innerText = `Showing ${start}-${end} of ${response.pagination.total} leads`;
        
    } catch (err) {
        showToast('Failed to load directory directory', 'error');
    }
}

// ==========================================================================
// TAB 3: USERS LIST (ADMIN ONLY)
// ==========================================================================
async function loadUsersTable() {
    try {
        const users = await apiCall('/users');
        const tbody = document.getElementById('users-table-body');
        tbody.innerHTML = '';
        
        users.forEach(u => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><strong>${escapeHTML(u.name)}</strong></td>
                <td><code>${escapeHTML(u.username)}</code></td>
                <td><span class="badge badge-role-${u.role}">${escapeHTML(u.role)}</span></td>
                <td>${formatDate(u.created_at)}</td>
            `;
            tbody.appendChild(tr);
        });
    } catch (err) {
        showToast('Failed to load team list', 'error');
    }
}

// ==========================================================================
// LEAD DETAIL DRAWER MODAL
// ==========================================================================
async function openLeadModal(leadId) {
    const modal = document.getElementById('detail-modal');
    modal.classList.remove('hidden');
    
    // Clear dynamic elements
    document.getElementById('notes-trail-container').innerHTML = `<p style="padding: 10px; color: var(--text-dim);">Loading logs...</p>`;
    document.getElementById('activity-trail-container').innerHTML = `<p style="padding: 10px; color: var(--text-dim);">Loading logs...</p>`;
    
    try {
        const lead = await apiCall(`/leads/${leadId}`);
        state.selectedLead = lead;
        
        // Set basic details
        document.getElementById('modal-lead-name').innerText = lead.name;
        document.getElementById('modal-lead-company').innerText = lead.company || 'Individual Client';
        document.getElementById('modal-source-badge').innerText = lead.source;
        document.getElementById('modal-lead-email').innerText = lead.email;
        document.getElementById('modal-lead-phone').innerText = lead.phone || '—';
        document.getElementById('modal-lead-created').innerText = formatDate(lead.created_at);
        document.getElementById('modal-lead-updated').innerText = formatDate(lead.updated_at);
        
        // Reset note input
        document.getElementById('modal-note-content').value = '';
        
        // 1. Render Admin Actions (Delete Lead)
        const actionsContainer = document.getElementById('modal-actions');
        actionsContainer.innerHTML = '';
        if (state.user.role === 'admin') {
            const deleteBtn = document.createElement('button');
            deleteBtn.className = 'btn btn-danger';
            deleteBtn.innerHTML = `<i class="fa-solid fa-trash"></i> Delete Lead`;
            deleteBtn.onclick = () => deleteCurrentLead(lead.id);
            actionsContainer.appendChild(deleteBtn);
        }
        
        // 2. Configure Client-Side Permissions for lifecycle controls
        const isAdmin = state.user.role === 'admin';
        const isAssignedToMe = lead.assigned_to === state.user.id;
        const isUnassigned = lead.assigned_to === null;
        
        const statusSelect = document.getElementById('modal-status-select');
        const assigneeSelect = document.getElementById('modal-assignee-select');
        const applyControlsBtn = document.getElementById('btn-save-modal-controls');
        
        statusSelect.value = lead.status;
        assigneeSelect.value = lead.assigned_to || '';
        
        // Set up Note Submission permission
        const noteTextarea = document.getElementById('modal-note-content');
        const noteSubmitBtn = document.getElementById('btn-submit-modal-note');
        
        // Setup Claim Button for members if lead is unassigned
        const controlPanel = document.querySelector('.lead-control-panel');
        
        // Remove existing claim buttons first
        const claimBtn = document.getElementById('btn-claim-lead');
        if (claimBtn) claimBtn.remove();
        
        if (isAdmin) {
            // Admins can do anything
            statusSelect.disabled = false;
            assigneeSelect.disabled = false;
            applyControlsBtn.classList.remove('hidden');
            
            noteTextarea.disabled = false;
            noteSubmitBtn.disabled = false;
            noteTextarea.placeholder = "Enter status log notes, negotiation details, or follow-up tasks...";
        } else {
            // Members restriction
            if (isAssignedToMe) {
                // Assigned to this member: can change status, add notes
                statusSelect.disabled = false;
                assigneeSelect.disabled = true; // cannot assign to others
                applyControlsBtn.classList.remove('hidden');
                
                noteTextarea.disabled = false;
                noteSubmitBtn.disabled = false;
                noteTextarea.placeholder = "Enter status log notes, negotiation details, or follow-up tasks...";
            } else {
                // Not assigned to this member
                statusSelect.disabled = true;
                assigneeSelect.disabled = true;
                applyControlsBtn.classList.add('hidden');
                
                noteTextarea.disabled = true;
                noteSubmitBtn.disabled = true;
                noteTextarea.placeholder = "🔒 Note entry disabled (Lead not assigned to you).";
                
                // If it is unassigned, member can "Claim" it
                if (isUnassigned) {
                    const claimBtnEl = document.createElement('button');
                    claimBtnEl.id = 'btn-claim-lead';
                    claimBtnEl.type = 'button';
                    claimBtnEl.className = 'btn btn-primary btn-block';
                    claimBtnEl.style.marginTop = '12px';
                    claimBtnEl.innerHTML = `<i class="fa-solid fa-hand-holding-hand"></i> Claim Lead Assignment`;
                    claimBtnEl.onclick = () => claimLeadSelf(lead.id);
                    controlPanel.appendChild(claimBtnEl);
                }
            }
        }
        
        // Load timelines
        loadLeadNotes(leadId);
        loadLeadActivities(leadId);
        
    } catch (err) {
        showToast('Error displaying lead file', 'error');
        closeLeadModal();
    }
}

function closeLeadModal() {
    document.getElementById('detail-modal').classList.add('hidden');
    state.selectedLead = null;
    
    // Refresh parent dashboard view
    refreshActiveTab();
}

async function deleteCurrentLead(leadId) {
    if (!confirm('Are you sure you want to permanently delete this lead? This action cannot be undone.')) {
        return;
    }
    
    try {
        await apiCall(`/leads/${leadId}`, 'DELETE');
        showToast('Lead deleted successfully', 'success');
        closeLeadModal();
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function claimLeadSelf(leadId) {
    try {
        await apiCall(`/leads/${leadId}`, 'PATCH', {
            assigned_to: state.user.id
        });
        showToast('Lead successfully assigned to you', 'success');
        // Reload modal to update permissions/buttons
        openLeadModal(leadId);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function updateLeadControls(e) {
    e.preventDefault();
    if (!state.selectedLead) return;
    
    const status = document.getElementById('modal-status-select').value;
    const assigneeVal = document.getElementById('modal-assignee-select').value;
    const assigned_to = assigneeVal === '' ? null : Number(assigneeVal);
    
    try {
        await apiCall(`/leads/${state.selectedLead.id}`, 'PATCH', {
            status,
            assigned_to
        });
        showToast('Lead controls updated successfully', 'success');
        
        // Reload modal fields and timeline
        openLeadModal(state.selectedLead.id);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function submitModalNote(e) {
    e.preventDefault();
    if (!state.selectedLead) return;
    
    const textarea = document.getElementById('modal-note-content');
    const content = textarea.value.trim();
    
    if (!content) return;
    
    try {
        await apiCall(`/leads/${state.selectedLead.id}/notes`, 'POST', { content });
        showToast('Note added successfully', 'success');
        textarea.value = '';
        
        // Refresh timelines
        loadLeadNotes(state.selectedLead.id);
        loadLeadActivities(state.selectedLead.id);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function loadLeadNotes(leadId) {
    const container = document.getElementById('notes-trail-container');
    try {
        const notes = await apiCall(`/leads/${leadId}/notes`);
        container.innerHTML = '';
        
        if (notes.length === 0) {
            container.innerHTML = `<p style="padding: 24px; text-align: center; color: var(--text-dim); font-size: 0.88rem;">No sales notes recorded yet.</p>`;
            return;
        }
        
        notes.forEach(n => {
            const item = document.createElement('div');
            item.className = 'timeline-item item-note animate-scale-up';
            item.innerHTML = `
                <div class="timeline-item-meta">
                    <span class="author-name">${escapeHTML(n.author_name || 'System / Client')}</span>
                    <span class="timestamp">${formatDate(n.created_at)}</span>
                </div>
                <div class="timeline-item-body">
                    ${escapeHTML(n.content)}
                </div>
            `;
            container.appendChild(item);
        });
    } catch (err) {
        container.innerHTML = `<p style="padding: 10px; color: var(--danger);">Failed to load sales notes.</p>`;
    }
}

async function loadLeadActivities(leadId) {
    const container = document.getElementById('activity-trail-container');
    try {
        const activities = await apiCall(`/leads/${leadId}/activities`);
        container.innerHTML = '';
        
        if (activities.length === 0) {
            container.innerHTML = `<p style="padding: 24px; text-align: center; color: var(--text-dim); font-size: 0.88rem;">No activity trails logged.</p>`;
            return;
        }
        
        activities.forEach(a => {
            const item = document.createElement('div');
            item.className = 'timeline-item item-activity animate-scale-up';
            item.innerHTML = `
                <div class="timeline-item-meta">
                    <span class="author-name">${escapeHTML(a.actor_name || 'System / Form')}</span>
                    <span class="timestamp">${formatDate(a.created_at)}</span>
                </div>
                <div class="timeline-item-body" style="font-size: 0.82rem; background: rgba(255,255,255,0.01); border-color: rgba(255,255,255,0.03);">
                    ${escapeHTML(a.description)}
                </div>
            `;
            container.appendChild(item);
        });
    } catch (err) {
        container.innerHTML = `<p style="padding: 10px; color: var(--danger);">Failed to load audit logs.</p>`;
    }
}

// ==========================================================================
// PUBLIC FORM CAPTURE CONTROLLER
// ==========================================================================
async function submitPublicLead(e) {
    e.preventDefault();
    
    const name = document.getElementById('capture-name').value.trim();
    const email = document.getElementById('capture-email').value.trim();
    const phone = document.getElementById('capture-phone').value.trim();
    const company = document.getElementById('capture-company').value.trim();
    const notes = document.getElementById('capture-notes').value.trim();
    
    const submitBtn = e.target.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Submitting...`;
    
    try {
        await apiCall('/leads', 'POST', {
            name,
            email,
            phone,
            company,
            notes,
            source: 'Website Capture'
        });
        
        showToast('Lead captured successfully! Our sales engineers will call you shortly.', 'success');
        e.target.reset();
    } catch (err) {
        showToast(err.message, 'error');
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = `<span>Submit Request</span> <i class="fa-solid fa-arrow-right"></i>`;
    }
}

// ==========================================================================
// LOGIN FORM CONTROLLER
// ==========================================================================
async function submitLogin(e) {
    e.preventDefault();
    
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value;
    
    const submitBtn = e.target.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Authenticating...`;
    
    try {
        const response = await apiCall('/auth/login', 'POST', { username, password });
        
        // Save auth data
        state.token = response.token;
        state.user = response.user;
        localStorage.setItem('token', response.token);
        
        showToast(`Welcome back, ${state.user.name}!`, 'success');
        e.target.reset();
        
        window.location.hash = '#portal';
    } catch (err) {
        showToast(err.message, 'error');
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = `<span>Authenticate</span> <i class="fa-solid fa-shield-halved"></i>`;
    }
}

// ==========================================================================
// ADMIN WORKSPACE: CREATE USER CONTROLLER
// ==========================================================================
async function submitCreateUser(e) {
    e.preventDefault();
    
    const name = document.getElementById('new-user-name').value.trim();
    const username = document.getElementById('new-user-username').value.trim();
    const password = document.getElementById('new-user-password').value;
    const role = document.getElementById('new-user-role').value;
    
    try {
        await apiCall('/users', 'POST', { name, username, password, role });
        showToast(`User account for "${name}" registered successfully.`, 'success');
        e.target.reset();
        
        // Refresh users tables and dropdown selection menus
        await loadUsersList();
        loadUsersTable();
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// ==========================================================================
// UTILITY HELPERS
// ==========================================================================
function escapeHTML(str) {
    if (!str) return '';
    return str.replace(/[&<>'"]/g, 
        tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
    );
}

function formatDate(isoString) {
    if (!isoString) return '—';
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return isoString;
    return date.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

// ==========================================================================
// INITIAL SETUP ON DOM LOAD
// ==========================================================================
document.addEventListener('DOMContentLoaded', () => {
    
    // Core Buttons Routing Navigation
    document.getElementById('btn-goto-login').addEventListener('click', () => window.location.hash = '#login');
    document.getElementById('btn-back-to-form').addEventListener('click', () => window.location.hash = '#home');
    document.getElementById('btn-logout').addEventListener('click', logout);
    
    // Forms submissions hooks
    document.getElementById('public-lead-form').addEventListener('submit', submitPublicLead);
    document.getElementById('login-form').addEventListener('submit', submitLogin);
    document.getElementById('create-user-form').addEventListener('submit', submitCreateUser);
    
    // Tab item click delegates
    document.querySelectorAll('.sidebar-nav .nav-item').forEach(btn => {
        btn.addEventListener('click', () => {
            const tabId = btn.dataset.tab;
            switchTab(tabId);
        });
    });
    
    // Refresh pipeline boards buttons
    document.querySelectorAll('.btn-refresh-leads').forEach(btn => {
        btn.addEventListener('click', refreshActiveTab);
    });
    
    // Directory Filters
    document.getElementById('btn-apply-filters').addEventListener('click', () => {
        state.filters.q = document.getElementById('filter-q').value.trim();
        state.filters.status = document.getElementById('filter-status').value;
        state.filters.assigned_to = document.getElementById('filter-assignee').value;
        state.filters.page = 1; // reset page to 1 on filter
        loadLeadsDirectory();
    });
    
    document.getElementById('btn-reset-filters').addEventListener('click', () => {
        document.getElementById('filter-q').value = '';
        document.getElementById('filter-status').value = '';
        document.getElementById('filter-assignee').value = '';
        
        state.filters.q = '';
        state.filters.status = '';
        state.filters.assigned_to = '';
        state.filters.page = 1;
        loadLeadsDirectory();
    });
    
    // Directory Table pagination bounds
    document.getElementById('btn-prev-page').addEventListener('click', () => {
        if (state.filters.page > 1) {
            state.filters.page--;
            loadLeadsDirectory();
        }
    });
    
    document.getElementById('btn-next-page').addEventListener('click', () => {
        if (state.filters.page < state.totalPages) {
            state.filters.page++;
            loadLeadsDirectory();
        }
    });
    
    // Details Modal actions hooks
    document.getElementById('btn-close-modal').addEventListener('click', closeLeadModal);
    document.getElementById('modal-control-form').addEventListener('submit', updateLeadControls);
    document.getElementById('modal-note-form').addEventListener('submit', submitModalNote);
    
    // Modal tab switches (Notes timeline vs activity log)
    document.querySelectorAll('.timeline-tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            // highlight btn
            document.querySelectorAll('.timeline-tab-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            // toggle container
            const id = btn.dataset.timeline;
            document.querySelectorAll('.timeline-content-pane').forEach(p => {
                if (p.id === id) p.classList.remove('hidden');
                else p.classList.add('hidden');
            });
        });
    });
    
    // Initialize report event listeners
    setupReportEvents();
    
    // Init Single Page App router
    initRouter();
});

// ==========================================================================
// ARCHITECTURE REPORT MODULE
// ==========================================================================
let reportEventsAttached = false;

function setupReportEvents() {
    if (reportEventsAttached) return;
    
    // Back button behavior
    document.getElementById('btn-report-back').addEventListener('click', () => {
        if (state.token) {
            window.location.hash = '#portal';
        } else {
            window.location.hash = '#home';
        }
    });
    
    // Inner Tab-switching within report
    document.querySelectorAll('.report-sidebar .report-tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.report-sidebar .report-tab-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            const targetPaneId = `report-tab-${btn.dataset.reportTab}`;
            document.querySelectorAll('.report-content .report-pane').forEach(pane => {
                if (pane.id === targetPaneId) {
                    pane.classList.remove('hidden');
                } else {
                    pane.classList.add('hidden');
                }
            });
        });
    });
    
    // Code Before/After Showcase toggle
    document.getElementById('btn-show-code-before').addEventListener('click', () => {
        document.getElementById('btn-show-code-before').classList.add('active');
        document.getElementById('btn-show-code-after').classList.remove('active');
        
        document.getElementById('code-block-before').classList.remove('hidden');
        document.getElementById('code-block-after').classList.add('hidden');
    });
    
    document.getElementById('btn-show-code-after').addEventListener('click', () => {
        document.getElementById('btn-show-code-before').classList.remove('active');
        document.getElementById('btn-show-code-after').classList.add('active');
        
        document.getElementById('code-block-before').classList.add('hidden');
        document.getElementById('code-block-after').classList.remove('hidden');
    });
    
    // Simulator checkboxes listener
    document.querySelectorAll('.sim-checkbox').forEach(chk => {
        chk.addEventListener('change', updateAdoptionSimulator);
    });
    
    reportEventsAttached = true;
}

function initReportView() {
    setupReportEvents();
    updateAdoptionSimulator();
}

function updateAdoptionSimulator() {
    const husky = document.getElementById('opt-husky').checked;
    const boilerplate = document.getElementById('opt-boilerplate').checked;
    const ci = document.getElementById('opt-ci').checked;
    const pair = document.getElementById('opt-pair').checked;
    const boyscout = document.getElementById('opt-boyscout').checked;
    
    let score = 0;
    let resistance = 90;
    let quality = 35;
    let feedback = "";
    
    if (husky) {
        score += 15;
        resistance -= 10;
        quality += 10;
    }
    if (boilerplate) {
        score += 20;
        resistance -= 20;
        quality += 10;
    }
    if (ci) {
        score += 25;
        resistance += 5;
        quality += 25;
    }
    if (pair) {
        score += 20;
        resistance -= 25;
        quality += 15;
    }
    if (boyscout) {
        score += 20;
        resistance -= 15;
        quality += 15;
    }
    
    score = Math.min(100, Math.max(0, score));
    resistance = Math.min(100, Math.max(0, resistance));
    quality = Math.min(100, Math.max(0, quality));
    
    const checkedCount = [husky, boilerplate, ci, pair, boyscout].filter(Boolean).length;
    if (checkedCount === 0) {
        feedback = "No adoption initiatives are active. The team is highly resistant, and codebase health will deteriorate over time.";
    } else if (checkedCount <= 2) {
        feedback = "Good start, but insufficient. Implementing automated linting or templates without CI gates or pairing will lead to inconsistent standard enforcement.";
    } else if (checkedCount <= 4) {
        feedback = "Strong progress! You're combining tools with cultural changes (pairing/boy-scouting). The team's resistance is dropping, and quality is rising steadily.";
    } else {
        feedback = "Outstanding! Enforcing CI checks, providing generators to reduce friction, pairing, and taking an incremental boy-scout approach achieves 100% adoption and minimum friction.";
    }
    
    document.getElementById('sim-score').innerText = `${score}%`;
    document.getElementById('fill-score').style.width = `${score}%`;
    
    document.getElementById('sim-resistance').innerText = `${resistance}%`;
    document.getElementById('fill-resistance').style.width = `${resistance}%`;
    
    document.getElementById('sim-quality').innerText = `${quality}%`;
    document.getElementById('fill-quality').style.width = `${quality}%`;
    
    document.getElementById('sim-feedback-message').innerText = feedback;
}
