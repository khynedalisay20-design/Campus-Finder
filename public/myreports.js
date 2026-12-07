document.addEventListener("DOMContentLoaded", async () => {
    const feedEl = document.getElementById("reports-feed");
    if (!feedEl) return;

    const supabase = window.supabaseClient;

    const userSession = JSON.parse(localStorage.getItem("campus_finder_user") || "null");
    const currentLoginEmail = (userSession?.email || "student@csucc.edu.ph").trim().toLowerCase();

    async function fetchAllReports() {
        let dbData = [];
        if (supabase) {
            try {
                const { data, error } = await supabase
                    .from("items")
                    .select("*")
                    .ilike("user_email", currentLoginEmail)
                    .order("created_at", { ascending: false });

                if (!error && data) dbData = data;
            } catch (networkErr) {
                console.warn("Supabase fetch blocked or offline (CORS/Network). Falling back to localStorage.", networkErr);
            }
        }

        const localStoredItems = JSON.parse(localStorage.getItem("campus_finder_items")) || [];
        const combinedItemsMap = new Map();

        dbData.forEach(item => combinedItemsMap.set(item.id.toUpperCase(), item));

        localStoredItems.forEach(item => {
            if ((item.user_email || "").toLowerCase() === currentLoginEmail.toLowerCase()) {
                combinedItemsMap.set(item.id.toUpperCase(), item);
            }
        });

        let allUserReports = Array.from(combinedItemsMap.values());

        const resolvedOverrides = JSON.parse(localStorage.getItem('campus_finder_resolved_overrides')) || {};
        allUserReports = allUserReports.map(item => {
            const override = resolvedOverrides[item.id.toUpperCase()];
            if (override) {
                return { ...item, ...override };
            }
            return item;
        });

        return allUserReports.filter(item => {
            const status = (item.status || "").toLowerCase();
            return status !== "returned" && status !== "resolved";
        });
    }

    async function fetchVerificationRequests(userReports) {
        let dbRequests = [];
        if (supabase && userReports.length > 0) {
            const itemIds = userReports.map(r => r.id);
            const { data, error } = await supabase
                .from("verification_requests")
                .select("*")
                .in("item_id", itemIds)
                .order("created_at", { ascending: false });

            if (!error && data) dbRequests = data;
        }

        const storedRequests = JSON.parse(localStorage.getItem('campus_finder_requests')) || [];
        const combined = [...dbRequests, ...storedRequests];

        const uniqueMap = new Map();
        combined.forEach(r => uniqueMap.set(r.id || r.item_id + r.sender_email, r));
        return Array.from(uniqueMap.values());
    }

    let reports = await fetchAllReports();
    let requests = await fetchVerificationRequests(reports);

    let activeFilter = "all";
    let currentModalItem = null;

    function updateAlertBadge() {
        const pendingReqsCount = requests.filter((r) => (r.status || "pending") === "pending").length;
        setTimeout(() => {
            const badge = document.getElementById("nav-alert-badge");
            if (badge) {
                badge.textContent = pendingReqsCount;
                badge.style.display = pendingReqsCount > 0 ? "inline-block" : "none";
            }
        }, 120);
    }

    async function renderReports(highlightId = null) {
        reports = await fetchAllReports();
        requests = await fetchVerificationRequests(reports);
        updateAlertBadge();

        reports.forEach((item) => {
            const isResolved = (item.status || "").toLowerCase() === "resolved" || (item.status || "").toLowerCase() === "returned";
            if (!isResolved && typeof window.registerOwnerReportCycle === "function") {
                window.registerOwnerReportCycle(item);
            }
        });

        const filtered = activeFilter === "all"
            ? reports
            : reports.filter((r) => {
                const status = (r.status || "open").toLowerCase();
                if (activeFilter === "matched") return status === "matched" || status === "active" || status === "open";
                if (activeFilter === "searching") return status === "searching" || status === "open" || status === "active";
                return status === activeFilter;
            });

        let htmlContent = "";

        if (requests.length > 0 && (activeFilter === "all" || activeFilter === "matched")) {
            const pendingRequests = requests.filter(r => (r.status || 'pending') === 'pending');
            const resolvedOrOtherRequests = requests.filter(r => (r.status || 'pending') !== 'pending');
            pendingRequests.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

            const latestPendingReq = pendingRequests.length > 0 ? pendingRequests[0] : null;
            const hiddenPendingReqs = pendingRequests.length > 1 ? pendingRequests.slice(1) : [];

            htmlContent += `
                <div style="background:#0b101d; border:1px solid rgba(91,91,230,0.35); border-radius:14px; padding:18px; margin-bottom:20px;">
                    <h3 style="font-size:0.95rem; color:#a5b4fc; margin-bottom:12px; display:flex; align-items:center; gap:8px;">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>
                        Verification & Contact Exchange Inbox (${pendingRequests.length} Pending)
                    </h3>
                    <div style="display:flex; flex-direction:column; gap:10px;">
            `;

            if (latestPendingReq) {
                htmlContent += renderSingleInboxRequest(latestPendingReq);
            }

            const collapsibleItems = [...hiddenPendingReqs, ...resolvedOrOtherRequests];
            if (collapsibleItems.length > 0) {
                htmlContent += `
                    <div style="margin-top:6px;">
                        <button type="button" id="toggle-inbox-btn" style="background:none; border:none; color:#818cf8; font-size:0.83rem; font-weight:600; cursor:pointer; padding:4px 0; display:inline-flex; align-items:center; gap:5px;">
                            <span>▼ View ${collapsibleItems.length} other request(s) (${hiddenPendingReqs.length} older pending)</span>
                        </button>
                        <div id="older-inbox-container" style="display: none; margin-top:10px; flex-direction:column; gap:10px;">
                            ${collapsibleItems.map(req => renderSingleInboxRequest(req)).join('')}
                        </div>
                    </div>
                `;
            }

            htmlContent += `</div></div>`;
        }

        if (!filtered.length && requests.length === 0) {
            feedEl.innerHTML = htmlContent + `<div class="empty-box">No active reports found under account <strong>${currentLoginEmail}</strong>.</div>`;
            return;
        }

        filtered.forEach((item) => {
            const isResolved = (item.status || "").toLowerCase() === "resolved" || (item.status || "").toLowerCase() === "returned";
            let badgeClass = isResolved ? "badge-resolved" : "badge-searching";
            let badgeLabel = isResolved ? "Returned" : "Active / Searching";

            if (item.status === "matched") {
                badgeClass = "badge-matched";
                badgeLabel = "Match Found";
            }

            let bottomSection = "";
            if (item.status === "matched" && item.match) {
                bottomSection = `
                    <div class="match-callout" onclick="event.stopPropagation();">
                        <div class="callout-text">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                            </svg>
                            <div>Possible match found: <strong>${item.match.title}</strong></div>
                        </div>
                        <button type="button" class="btn-review" data-id="${item.id}">Review Match</button>
                    </div>
                `;
            } else if (!isResolved) {
                bottomSection = `<div class="status-note">Actively scanning newly submitted campus items.</div>`;
            } else {
                bottomSection = `<div class="status-note resolved-note">✓ Item verified and returned successfully.</div>`;
            }

            htmlContent += `
                <article id="card-${item.id}" class="report-card ${highlightId === item.id ? "highlight" : ""}" data-view-id="${item.id}">
                    <div class="report-card-top">
                        <div class="report-title-group">
                            <span class="rep-code">${item.id}</span>
                            <h2>${item.title} (${item.type ? item.type.toUpperCase() : 'ITEM'})</h2>
                        </div>
                        <div style="display:flex; align-items:center; gap:10px;">
                            <span class="status-badge ${badgeClass}">${badgeLabel}</span>
                            
                            <!-- Three Dots Options Menu -->
                            <div class="card-options-container" onclick="event.stopPropagation();">
                                <button type="button" class="card-options-btn" onclick="toggleCardMenu('${item.id}', event)" title="Options">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                                        <circle cx="12" cy="12" r="1"/>
                                        <circle cx="12" cy="5" r="1"/>
                                        <circle cx="12" cy="19" r="1"/>
                                    </svg>
                                </button>
                                <div id="menu-${item.id}" class="card-dropdown-menu">
                                    <button type="button" class="dropdown-action-btn" onclick="openEditReportModal('${item.id}')">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                                        Edit Report
                                    </button>
                                    <button type="button" class="dropdown-action-btn delete-btn" onclick="deleteReportRecord('${item.id}')">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                                        Delete Record
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div class="report-meta">
                        <span>📍 ${item.location || "Campus Grounds"}</span>
                        <span class="dot-sep">&bull;</span>
                        <span>${item.category || "General"}</span>
                        <span class="dot-sep">&bull;</span>
                        <span style="color: #a5b4fc;">Account: ${item.user_email || currentLoginEmail}</span>
                    </div>
                    ${bottomSection}
                </article>
            `;
        });

        feedEl.innerHTML = htmlContent;

        const toggleInboxBtn = document.getElementById("toggle-inbox-btn");
        if (toggleInboxBtn) {
            toggleInboxBtn.onclick = () => {
                const container = document.getElementById("older-inbox-container");
                if (container) {
                    const isHidden = container.style.display === "none";
                    container.style.display = isHidden ? "flex" : "none";
                    const totalHidden = container.children.length;
                    toggleInboxBtn.innerHTML = isHidden ? `<span>▲ Hide other requests</span>` : `<span>▼ View ${totalHidden} other request(s)</span>`;
                }
            };
        }

        feedEl.querySelectorAll(".btn-review").forEach((btn) => {
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                openReviewModal(btn.dataset.id);
            });
        });

        feedEl.querySelectorAll(".report-card[data-view-id]").forEach((card) => {
            card.addEventListener("click", () => {
                openViewItemModal(card.dataset.viewId);
            });
        });

        if (typeof window.checkOwnerUnreturnedNotifications === "function") {
            window.checkOwnerUnreturnedNotifications();
        }
    }

    // Three-Dots Menu Toggle Handlers
    window.toggleCardMenu = function (id, event) {
        event.stopPropagation();
        document.querySelectorAll('.card-dropdown-menu').forEach(menu => {
            if (menu.id !== `menu-${id}`) menu.classList.remove('show');
        });
        const menu = document.getElementById(`menu-${id}`);
        if (menu) menu.classList.toggle('show');
    };

    window.addEventListener('click', () => {
        document.querySelectorAll('.card-dropdown-menu').forEach(menu => menu.classList.remove('show'));
    });

    // Delete Record Function
    window.deleteReportRecord = async function (id) {
        if (!confirm("Are you sure you want to permanently delete this report record?")) return;

        if (supabase) {
            const { error } = await supabase.from("items").delete().eq("id", id);
            if (error) {
                alert(`Failed to delete record: ${error.message}`);
                return;
            }
        }

        const cycles = JSON.parse(localStorage.getItem("campus_finder_owner_cycles")) || {};
        delete cycles[id.toUpperCase()];
        localStorage.setItem("campus_finder_owner_cycles", JSON.stringify(cycles));

        alert("Report record deleted successfully.");
        await renderReports();
    };

    // Edit Report Modal Handlers
    window.openEditReportModal = function (id) {
        const item = reports.find(r => r.id === id);
        if (!item) return;

        document.getElementById("edit-item-id").value = item.id;
        document.getElementById("edit-item-title").value = item.title || "";
        document.getElementById("edit-item-location").value = item.location || "";
        document.getElementById("edit-item-desc").value = item.description || "";

        document.getElementById("edit-item-modal").classList.add("open");
    };

    function closeEditReportModal() {
        document.getElementById("edit-item-modal").classList.remove("open");
    }

    document.getElementById("close-edit-modal-btn")?.addEventListener("click", closeEditReportModal);
    document.getElementById("cancel-edit-btn")?.addEventListener("click", closeEditReportModal);

    document.getElementById("editReportForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const id = document.getElementById("edit-item-id").value;
        const updatedTitle = document.getElementById("edit-item-title").value.trim();
        const updatedLocation = document.getElementById("edit-item-location").value.trim();
        const updatedDesc = document.getElementById("edit-item-desc").value.trim();

        const updatePayload = {
            title: updatedTitle,
            location: updatedLocation,
            description: updatedDesc
        };

        if (supabase) {
            const { error } = await supabase.from("items").update(updatePayload).eq("id", id);
            if (error) {
                alert(`Failed to update report: ${error.message}`);
                return;
            }
        }

        closeEditReportModal();
        alert("Report updated successfully!");
        await renderReports();
    });

    function renderSingleInboxRequest(req) {
        const status = req.status || "pending";
        const isPending = status === "pending";
        const isApproved = status === "approved" || status === "accepted";
        const isDeclined = status === "rejected" || status === "declined";

        let statusIndicator = `<span style="font-size:0.78rem; font-weight:700; color:#fbbf24;">⏳ Pending</span>`;
        if (isApproved) statusIndicator = `<span style="font-size:0.78rem; font-weight:700; color:#34d399;">✓ Approved & Unlocked</span>`;
        if (isDeclined) statusIndicator = `<span style="font-size:0.78rem; font-weight:700; color:#f87171;">✕ Declined</span>`;

        return `
            <div style="background:#111827; border:1px solid rgba(255,255,255,0.08); border-left:3px solid ${isApproved ? '#34d399' : isDeclined ? '#f43f5e' : '#fbbf24'}; border-radius:10px; padding:12px 14px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                <div>
                    <div style="font-size:0.85rem; font-weight:700; color:#fff;">${req.sender_name || 'Student'} (${req.sender_email || 'student@csucc.edu.ph'})</div>
                    <div style="font-size:0.8rem; color:#cbd5e1; margin-top:2px;">Item: <strong>${req.item_title || 'Item'}</strong> (ID: ${req.item_id})</div>
                    <div style="font-size:0.78rem; color:#fde68a; margin-top:4px;">Submitted Proof: &ldquo;<em>${req.proof_text || 'None'}</em>&rdquo;</div>
                    ${isApproved ? `<div style="font-size:0.78rem; color:#34d399; margin-top:4px;">Unlocked Contact — FB: <strong>${req.sender_fb || 'N/A'}</strong> | Phone: <strong>${req.sender_phone || 'N/A'}</strong></div>` : ""}
                </div>
                <div>
                    ${isPending ? `
                        <div style="display:flex; gap:6px;">
                            <button type="button" class="btn-review" onclick="handleReqAction('${req.id}', 'approve')" style="background:#10b981; padding:6px 12px; font-size:0.78rem;">Approve & Unlock</button>
                            <button type="button" class="btn-outline" onclick="handleReqAction('${req.id}', 'reject')" style="padding:6px 12px; font-size:0.78rem; border-color:rgba(244,63,94,0.4); color:#f87171;">Decline</button>
                        </div>
                    ` : statusIndicator}
                </div>
            </div>
        `;
    }

    window.handleReqAction = async function (reqId, action) {
        if (!supabase) return;
        const newStatus = action === "approve" ? "approved" : "rejected";
        await supabase.from("verification_requests").update({ status: newStatus }).eq("id", reqId);

        const storedReqs = JSON.parse(localStorage.getItem("campus_finder_requests")) || [];
        const updatedStored = storedReqs.map(r => r.id === reqId ? { ...r, status: newStatus } : r);
        localStorage.setItem("campus_finder_requests", JSON.stringify(updatedStored));

        await renderReports();
    };

    function openViewItemModal(reportId) {
        const item = reports.find((r) => r.id === reportId);
        if (!item) return;
        currentModalItem = item;

        document.getElementById("view-modal-title").textContent = item.title;
        document.getElementById("view-modal-code").textContent = `Report ID: ${item.id} • Type: ${(item.type || 'lost').toUpperCase()}`;

        const imgSrc = item.image || "directory/home.png";
        const createdDate = item.created_at ? new Date(item.created_at).toLocaleString() : "Recently";
        const isAlreadyResolved = (item.status || "").toLowerCase() === "resolved" || (item.status || "").toLowerCase() === "returned";

        const markReturnedBtn = document.getElementById("markReturnedModalBtn");
        if (markReturnedBtn) {
            if (isAlreadyResolved) {
                markReturnedBtn.textContent = "Returned";
                markReturnedBtn.style.borderColor = "#34d399";
                markReturnedBtn.style.color = "#34d399";
                markReturnedBtn.style.background = "rgba(52, 211, 153, 0.12)";
                markReturnedBtn.style.cursor = "default";
                markReturnedBtn.onclick = null;
            } else {
                markReturnedBtn.textContent = "Mark as Returned";
                markReturnedBtn.style.borderColor = "rgba(52,211,153,0.4)";
                markReturnedBtn.style.color = "#34d399";
                markReturnedBtn.style.background = "transparent";
                markReturnedBtn.style.cursor = "pointer";
                markReturnedBtn.onclick = () => {
                    showUiConfirmation(
                        "Mark Item as Returned?",
                        `Are you sure you want to mark "${item.title}" as successfully returned to the owner? This will update its status.`,
                        async () => {
                            await markItemAsReturned(item.id, item.user_email || currentLoginEmail);
                        }
                    );
                };
            }
            markReturnedBtn.style.display = "inline-block";
        }

        const statusColor = isAlreadyResolved ? "#34d399" : "#60a5fa";
        const statusText = isAlreadyResolved ? "Returned" : (item.status || "open");

        document.getElementById("view-modal-body").innerHTML = `
            <div class="modal-img-frame">
                <img src="${imgSrc}" alt="${item.title}" class="item-detail-img" onerror="this.src='directory/home.png';" />
            </div>
            <div class="item-detail-row"><span>Category:</span><strong>${item.category || "General"}</strong></div>
            <div class="item-detail-row"><span>Location:</span><strong>📍 ${item.location || "Campus Grounds"}</strong></div>
            <div class="item-detail-row"><span>Status:</span><strong style="text-transform: capitalize; color: ${statusColor};">${statusText}</strong></div>
            <div class="item-detail-row"><span>Submitted On:</span><strong>${createdDate}</strong></div>
            <div style="margin-top: 6px;">
                <span style="font-size: 0.78rem; text-transform: uppercase; font-weight: 700; color: #94a3b8; display: block; margin-bottom: 4px;">Detailed Description:</span>
                <p style="font-size: 0.86rem; color: #e2e8f0; background: #0b101d; padding: 12px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.06); line-height: 1.5;">
                    ${item.description || "No description provided."}
                </p>
            </div>
        `;

        document.getElementById("view-item-modal").classList.add("open");
    }

    function closeViewItemModal() {
        document.getElementById("view-item-modal").classList.remove("open");
    }

    document.getElementById("close-view-modal-btn")?.addEventListener("click", closeViewItemModal);
    document.getElementById("close-view-btn")?.addEventListener("click", closeViewItemModal);

    async function markItemAsReturned(itemId, userEmail) {
        const timestamp = new Date().toISOString();
        const updatePayload = {
            status: "returned",
            returned_at: timestamp,
            resolved_note: "Handed over to verified owner."
        };

        if (supabase) {
            await supabase
                .from("items")
                .update(updatePayload)
                .eq("id", itemId);
        }

        const resolvedOverrides = JSON.parse(localStorage.getItem('campus_finder_resolved_overrides')) || {};
        resolvedOverrides[itemId.toUpperCase()] = updatePayload;
        localStorage.setItem('campus_finder_resolved_overrides', JSON.stringify(resolvedOverrides));

        const cycles = JSON.parse(localStorage.getItem("campus_finder_owner_cycles")) || {};
        delete cycles[itemId.toUpperCase()];
        localStorage.setItem("campus_finder_owner_cycles", JSON.stringify(cycles));

        if (currentModalItem) {
            currentModalItem.status = "returned";
        }

        closeViewItemModal();
        await renderReports();
    }

    function showUiConfirmation(title, message, onConfirm) {
        let existing = document.getElementById("customUiConfirmModal");
        if (existing) existing.remove();

        const modal = document.createElement("div");
        modal.id = "customUiConfirmModal";
        modal.style.cssText = "position:fixed; inset:0; background:rgba(5,8,17,0.85); backdrop-filter:blur(4px); display:flex; align-items:center; justify-content:center; z-index:9999; padding:20px;";

        modal.innerHTML = `
            <div style="background:#111827; border:1px solid rgba(255,255,255,0.12); border-radius:16px; max-width:390px; width:100%; padding:24px; box-shadow:0 24px 48px rgba(0,0,0,0.55); font-family:Inter,sans-serif;">
                <h3 style="font-size:1.05rem; font-weight:800; color:#ffffff; margin:0 0 8px;">${title}</h3>
                <p style="font-size:0.84rem; color:#cbd5e1; line-height:1.5; margin:0 0 20px;">${message}</p>
                <div style="display:flex; justify-content:flex-end; gap:10px;">
                    <button type="button" id="uiCancelBtn" style="padding:9px 16px; border-radius:10px; background:#1e293b; border:1px solid rgba(255,255,255,0.1); color:#e2e8f0; font-weight:600; cursor:pointer;">Cancel</button>
                    <button type="button" id="uiConfirmBtn" style="padding:9px 16px; border-radius:10px; background:#10b981; border:1px solid rgba(16,185,129,0.4); color:#ffffff; font-weight:700; cursor:pointer;">Confirm</button>
                </div>
            </div>
        `;

        document.body.appendChild(modal);

        modal.querySelector("#uiCancelBtn").onclick = () => modal.remove();
        modal.querySelector("#uiConfirmBtn").onclick = () => {
            modal.remove();
            if (typeof onConfirm === "function") onConfirm();
        };
        modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    }

    document.querySelectorAll(".filter-pill").forEach((pill) => {
        pill.addEventListener("click", async () => {
            document.querySelectorAll(".filter-pill").forEach((p) => p.classList.remove("active"));
            pill.classList.add("active");
            activeFilter = pill.dataset.filter;
            await renderReports();
        });
    });

    await renderReports();
});