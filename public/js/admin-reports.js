document.addEventListener('DOMContentLoaded', () => {
  let csrfToken = '';
  let currentPage = 1;
  let totalPages = 1;
  const pageLimit = 20;
  let searchTimer = null;
  let reportView = 'open';
  let listRequestVersion = 0;

  const accessGuardCard = document.getElementById('accessGuardCard');
  const guardTitle = document.getElementById('guardTitle');
  const guardMessage = document.getElementById('guardMessage');
  const adminContent = document.getElementById('adminContent');
  const btnAdminLogout = document.getElementById('btnAdminLogout');

  const filterQuery = document.getElementById('filterQuery');
  const filterStatus = document.getElementById('filterStatus');
  const filterType = document.getElementById('filterType');
  const filterFromDate = document.getElementById('filterFromDate');
  const filterToDate = document.getElementById('filterToDate');
  const btnRefreshList = document.getElementById('btnRefreshList');
  const listFeedback = document.getElementById('listFeedback');
  const reportsTableBody = document.getElementById('reportsTableBody');
  const paginationInfo = document.getElementById('paginationInfo');
  const btnPrevPage = document.getElementById('btnPrevPage');
  const btnNextPage = document.getElementById('btnNextPage');

  const reviewModal = document.getElementById('reviewModal');
  const reviewModalBackdrop = document.getElementById('reviewModalBackdrop');
  const btnCloseReviewModal = document.getElementById('btnCloseReviewModal');
  const reviewModalTitle = document.getElementById('reviewModalTitle');
  const reviewModalSubtitle = document.getElementById('reviewModalSubtitle');
  const reviewModalBody = document.getElementById('reviewModalBody');

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatVietnamTime(isoStr) {
    if (!isoStr) return '—';
    try {
      return new Intl.DateTimeFormat('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      }).format(new Date(isoStr));
    } catch (e) {
      return isoStr;
    }
  }

  function statusLabel(st, recStatus = 'none') {
    if (st === 'awaiting_misa_check') {
      if (recStatus === 'reconciled') return 'Đã đối soát';
      if (recStatus === 'mismatched') return 'Còn chênh lệch';
      if (recStatus === 'insufficient_data') return 'Chưa đủ dữ liệu đối chiếu';
      return 'Chờ kiểm kê trên MISA';
    }
    const map = {
      pending: 'Chờ duyệt',
      needs_recheck: 'Cần kiểm tra lại',
      rejected: 'Đã từ chối'
    };
    return map[st] || st;
  }

  let activeJobPollTimer = null;
  function stopJobPolling() {
    if (activeJobPollTimer) {
      clearInterval(activeJobPollTimer);
      activeJobPollTimer = null;
    }
  }

  function typeLabel(rt) {
    const map = {
      available_sizes: 'Chỉ báo size còn',
      size_quantities: 'Theo từng size',
      total_quantity: 'Tổng số lượng'
    };
    return map[rt] || rt;
  }

  function showGuard(title, message) {
    adminContent.style.display = 'none';
    accessGuardCard.style.display = 'block';
    guardTitle.textContent = title;
    guardMessage.textContent = message;
  }

  async function verifyAdminSession() {
    try {
      const res = await fetch('/api/staff-auth/me', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store'
      });
      if (!res.ok) {
        showGuard('Chưa đăng nhập Admin', 'Vui lòng quay lại trang tra cứu và đăng nhập bằng tài khoản Admin.');
        return false;
      }
      const data = await res.json().catch(() => ({}));
      if (!data.authenticated || !data.user || data.user.mustChangePassword || data.user.role !== 'admin') {
        showGuard('Không có quyền truy cập (403)', 'Chỉ tài khoản Admin đã hoàn tất xác thực mới được xem báo cáo tồn thực tế.');
        return false;
      }
      csrfToken = data.csrfToken || '';
      accessGuardCard.style.display = 'none';
      adminContent.style.display = 'block';
      btnAdminLogout.style.display = 'inline-flex';
      return true;
    } catch (e) {
      showGuard('Lỗi kết nối', e.message);
      return false;
    }
  }

  async function loadReportsList() {
    const requestVersion = ++listRequestVersion;
    listFeedback.style.display = 'none';
    reportsTableBody.innerHTML = '<tr><td colspan="6" class="empty-state">Đang tải báo cáo...</td></tr>';

    const params = new URLSearchParams({
      page: String(currentPage),
      limit: String(pageLimit),
      view: reportView,
      status: filterStatus.value,
      reportType: filterType.value
    });
    if (filterQuery.value.trim()) params.set('q', filterQuery.value.trim());
    if (filterFromDate.value) params.set('fromDate', filterFromDate.value);
    if (filterToDate.value) params.set('toDate', filterToDate.value);

    try {
      const res = await fetch(`/api/admin/stock-reports?${params.toString()}`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store'
      });
      const data = await res.json().catch(() => ({}));
      if (requestVersion !== listRequestVersion) return;
      if (!res.ok || !data.success) {
        reportsTableBody.innerHTML = '<tr><td colspan="6" class="empty-state">Không tải được danh sách.</td></tr>';
        listFeedback.textContent = data.message || 'Lỗi tải dữ liệu.';
        listFeedback.className = 'feedback-banner error';
        listFeedback.style.display = 'block';
        return;
      }

      totalPages = data.totalPages || 1;
      paginationInfo.textContent = `Trang ${data.page}/${totalPages} • Tổng ${data.total} báo cáo`;
      btnPrevPage.disabled = currentPage <= 1;
      btnNextPage.disabled = currentPage >= totalPages;

      const items = data.items || [];
      if (items.length === 0) {
        reportsTableBody.innerHTML = '<tr><td colspan="6" class="empty-state">Không có báo cáo nào phù hợp.</td></tr>';
        return;
      }

      reportsTableBody.innerHTML = items.map(r => `
        <tr>
          <td>
            <img src="${escapeHtml(r.productImageUrl || '/images/placeholder.svg')}"
                 alt="${escapeHtml(r.productName || r.productSku)}"
                 title="${escapeHtml(r.reportCode)} (Rev ${r.currentRevision})"
                 loading="lazy"
                 style="width:48px;height:48px;object-fit:cover;border-radius:8px;border:1px solid var(--border-hairline);display:block;"
                 onerror="if(!this.dataset.tried){this.dataset.tried='1';if(this.src.includes('.png'))this.src=this.src.replace('.png','.jpg');else if(this.src.includes('.jpg'))this.src=this.src.replace('.jpg','.png');}else{this.src='https://images.unsplash.com/photo-1541099649105-f69ad21f3246?auto=format&fit=crop&w=120&q=80';}">
          </td>
          <td>${escapeHtml(r.reporterDisplayName)}</td>
          <td><strong>${escapeHtml(r.productSku)}</strong> (${escapeHtml(r.productColor)})<br><span style="font-size:0.76rem;color:var(--text-secondary);">${escapeHtml(r.productName)}</span></td>
          <td>${escapeHtml(typeLabel(r.reportType))}</td>
          <td><span class="sr-status-pill sr-status-${escapeHtml(r.status)}">${escapeHtml(statusLabel(r.status, r.reconciliationStatus))}</span></td>
          <td><button type="button" class="btn-mini" data-open-id="${escapeHtml(r.id)}">Xem & Duyệt</button></td>
        </tr>
      `).join('');

      reportsTableBody.querySelectorAll('button[data-open-id]').forEach(btn => {
        btn.addEventListener('click', () => openReportDetail(btn.dataset.openId));
      });
    } catch (err) {
      if (requestVersion !== listRequestVersion) return;
      reportsTableBody.innerHTML = '<tr><td colspan="6" class="empty-state">Lỗi kết nối máy chủ.</td></tr>';
    }
  }

  function renderPayloadText(reportType, payload) {
    if (reportType === 'available_sizes') {
      const list = (payload.availableVariants || []).map(v => v.size || v.skuVariant);
      return `Size thực tế còn hàng: <strong>${escapeHtml(list.join(', '))}</strong> <em>(các size không chọn không được hiểu là hết hàng)</em>`;
    }
    if (reportType === 'size_quantities') {
      const list = (payload.items || []).map(it => `${it.size}: <strong>${it.countedQty}</strong>`);
      return `Số lượng theo size: ${list.map(x => x).join(' • ')}`;
    }
    if (reportType === 'total_quantity') {
      return `Tổng số lượng (riêng sản phẩm/màu này): <strong>${Number(payload.totalQty)}</strong> chiếc`;
    }
    return '';
  }

  function renderComparisonSection(r, comparison) {
    if (!comparison) return '';
    let html = `<div class="sr-confirm-box" style="margin-top:0.65rem;">`;
    html += `<div style="font-weight:600;margin-bottom:0.35rem;">Đối chiếu với tồn hệ thống mới nhất</div>`;

    if (comparison.stockChangedSinceSubmit) {
      html += `<div class="notice-box">Dữ liệu tồn nguồn đã thay đổi hoặc được cập nhật sau thời điểm gửi báo cáo. Báo cáo có thể đã cũ, cần kiểm tra lại trước khi đối chiếu.</div>`;
    }

    if (comparison.comparisonStatus === 'insufficient_data') {
      html += `<div style="color:#fbbf24;">${escapeHtml(comparison.comparisonNote)}</div>`;
    } else if (comparison.comparisonStatus === 'not_applicable') {
      html += `<div>${escapeHtml(comparison.comparisonNote)}</div>`;
      html += `<div style="font-size:0.78rem;color:var(--text-secondary);margin-top:0.25rem;">Tồn hệ thống mới nhất (tham khảo): ${comparison.latestSystemStock} chiếc (cập nhật: ${escapeHtml(formatVietnamTime(comparison.latestSystemUpdatedAt))})</div>`;
    } else if (comparison.comparisonStatus === 'total_compared') {
      const diffSign = comparison.totalDiff > 0 ? `+${comparison.totalDiff}` : `${comparison.totalDiff}`;
      html += `<div>${escapeHtml(comparison.comparisonNote)}</div>`;
      html += `<div style="margin-top:0.3rem;">Thực đếm màu này: <strong>${r.payload.totalQty}</strong> | Tồn hệ thống mới nhất: <strong>${comparison.latestSystemStock}</strong> | Chênh lệch: <strong>${escapeHtml(diffSign)}</strong></div>`;
      html += `<div style="font-size:0.74rem;color:var(--text-secondary);">Cập nhật nguồn lúc: ${escapeHtml(formatVietnamTime(comparison.latestSystemUpdatedAt))}</div>`;
    } else {
      html += `<div style="font-size:0.78rem;margin-bottom:0.4rem;">${escapeHtml(comparison.comparisonNote)} (Cập nhật nguồn: ${escapeHtml(formatVietnamTime(comparison.latestSystemUpdatedAt))})</div>`;
      html += `<table class="staff-table"><thead><tr><th>Size (SKU)</th><th>Thực đếm</th><th>HT mới nhất</th><th>Chênh lệch</th></tr></thead><tbody>`;
      for (const row of (comparison.variantDiffs || [])) {
        const diffText = row.status === 'insufficient_data'
          ? 'Chưa đủ dữ liệu'
          : (row.diff > 0 ? `+${row.diff}` : String(row.diff));
        html += `<tr>
          <td><strong>${escapeHtml(row.size)}</strong> <code style="font-size:0.72rem;">${escapeHtml(row.skuVariant)}</code></td>
          <td>${row.countedQty}</td>
          <td>${row.latestSystemStock !== null ? row.latestSystemStock : '—'}</td>
          <td><strong>${escapeHtml(diffText)}</strong></td>
        </tr>`;
      }
      html += `</tbody></table>`;
    }

    html += `</div>`;
    return html;
  }

  async function openReportDetail(reportId) {
    stopJobPolling();
    reviewModal.style.display = 'flex';
    reviewModalBody.innerHTML = '<div class="empty-state">Đang tải chi tiết báo cáo...</div>';

    try {
      const res = await fetch(`/api/admin/stock-reports/${encodeURIComponent(reportId)}`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        reviewModalBody.innerHTML = `<div class="empty-state">${escapeHtml(data.message || 'Không tải được chi tiết.')}</div>`;
        return;
      }

      const r = data.report;
      const comp = data.comparison;
      const revisions = data.revisions || [];
      const reviews = data.reviews || [];
      const reconciliations = data.reconciliations || [];
      const latestJob = data.latestJob || null;

      reviewModalTitle.textContent = `${r.reportCode} — ${r.productSku} (${r.productColor})`;
      reviewModalSubtitle.textContent = `Nhân viên: ${r.reporterDisplayName} (${r.reporterUsername}) • Rev ${r.currentRevision} • Chi nhánh: ${r.branchId}`;

      let html = '';
      if (data.otherOpenReportsCount > 0) {
        html += `<div class="notice-box">Lưu ý: Hiện còn ${data.otherOpenReportsCount} báo cáo đang mở khác cho cùng sản phẩm/màu (${escapeHtml(r.productSku)}). Không tự gộp vì có thể khác thời điểm/phạm vi kiểm đếm.</div>`;
      }

      html += `
        <div class="sr-confirm-box">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.4rem;">
            <strong>Nội dung nhân viên báo (Rev ${r.currentRevision})</strong>
            <span class="sr-status-pill sr-status-${escapeHtml(r.status)}">${escapeHtml(statusLabel(r.status, r.reconciliationStatus))}</span>
          </div>
          <div style="font-size:0.82rem;line-height:1.55;">
            <div><strong>Sản phẩm:</strong> ${escapeHtml(r.productName)} (${escapeHtml(r.productSku)} — ${escapeHtml(r.productColor)})</div>
            <div>${renderPayloadText(r.reportType, r.payload)}</div>
            <div><strong>Thời điểm kiểm đếm:</strong> ${escapeHtml(formatVietnamTime(r.countedAt))} | <strong>Gửi lúc:</strong> ${escapeHtml(formatVietnamTime(r.submittedAt))}</div>
            ${r.scope ? `<div><strong>Phạm vi:</strong> ${escapeHtml(r.scope)}</div>` : ''}
            ${r.note ? `<div><strong>Ghi chú:</strong> ${escapeHtml(r.note)}</div>` : ''}
            <div style="margin-top:0.35rem;font-size:0.76rem;color:var(--text-secondary);">
              Snapshot tồn hệ thống lúc gửi: <strong>${Number(r.snapshot.totalSystemStock)}</strong> chiếc (dữ liệu nguồn lúc ${escapeHtml(formatVietnamTime(r.snapshot.systemUpdatedAt))}).
              <em>Lưu ý: Tồn lúc gửi không đồng nghĩa tồn tại thời điểm kiểm đếm.</em>
            </div>
          </div>
        </div>
      `;

      html += renderComparisonSection(r, comp);

      if (r.status === 'pending') {
        const refOnlyNote = r.reportType !== 'size_quantities'
          ? '<div style="font-size:0.76rem;color:#fbbf24;margin-bottom:0.4rem;">Lưu ý: Báo cáo chỉ có size hoặc tổng số lượng sẽ được chấp nhận làm thông tin tham khảo để kiểm kê trên MISA (chưa đủ số lượng theo biến thể để điều chỉnh tự động).</div>'
          : '';
        html += `
          <div class="sr-confirm-box" style="margin-top:0.65rem;">
            <div style="font-weight:600;margin-bottom:0.4rem;">Xử lý báo cáo (Rev ${r.currentRevision})</div>
            ${refOnlyNote}
            <textarea id="adminReviewReason" class="input-textarea" rows="2" maxlength="500" placeholder="Nhập lý do (bắt buộc khi Yêu cầu kiểm tra lại hoặc Từ chối; tùy chọn khi Chấp nhận)..."></textarea>
            <div id="reviewActionFeedback" class="feedback-banner" style="display:none;margin-top:0.5rem;"></div>
            <div class="review-actions-row">
              <button type="button" class="btn-review-accept" data-review-action="awaiting_misa_check">✓ Chấp nhận → Chờ kiểm kê trên MISA</button>
              <button type="button" class="btn-review-recheck" data-review-action="needs_recheck">↻ Yêu cầu kiểm tra lại</button>
              <button type="button" class="btn-review-reject" data-review-action="rejected">✕ Từ chối</button>
            </div>
          </div>
        `;
      }

      if (r.status === 'awaiting_misa_check' && r.reconciliationStatus !== 'reconciled') {
        const pad = n => String(n).padStart(2, '0');
        const dNow = new Date();
        const defaultMisaDt = `${dNow.getFullYear()}-${pad(dNow.getMonth() + 1)}-${pad(dNow.getDate())}T${pad(dNow.getHours())}:${pad(dNow.getMinutes())}`;
        html += `
          <div class="sr-confirm-box" style="margin-top:0.65rem;">
            <div style="font-weight:600;margin-bottom:0.45rem;">Đã cập nhật MISA — Đồng bộ & Đối soát (Rev ${r.currentRevision})</div>
            <div id="reconcileJobStatusBox" style="margin-bottom:0.55rem;"></div>
            <label style="display:flex;align-items:center;gap:0.45rem;font-size:0.8rem;margin-bottom:0.5rem;cursor:pointer;">
              <input type="checkbox" id="chkAdminConfirmedMisa">
              <span>Tôi xác nhận đã thao tác kiểm kê / cập nhật trực tiếp trên MISA cho ${escapeHtml(r.productSku)} (${escapeHtml(r.productColor)}).</span>
            </label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.5rem;margin-bottom:0.5rem;">
              <div>
                <label class="input-label">Thời điểm hoàn tất trên MISA:</label>
                <input type="datetime-local" id="misaUpdatedAtInput" class="staff-text-input" value="${defaultMisaDt}">
              </div>
              <div>
                <label class="input-label">Mã/số phiếu kiểm kê (admin tự nhập, không xác minh qua API):</label>
                <input type="text" id="misaVoucherInput" class="staff-text-input" maxlength="64" placeholder="VD: KK-2026-001">
              </div>
            </div>
            <textarea id="misaAdminNoteInput" class="input-textarea" rows="2" maxlength="500" placeholder="Ghi chú đối soát (tùy chọn)..."></textarea>
            <div id="reconcileFeedback" class="feedback-banner" style="display:none;margin-top:0.5rem;"></div>
            <div class="review-actions-row">
              <button type="button" id="btnTriggerReconcile" class="btn-review-accept">Đã cập nhật MISA — đồng bộ & đối soát</button>
              ${r.reconciliationStatus === 'mismatched' ? `
                <button type="button" id="btnRecheckAfterMismatch" class="btn-review-recheck">↻ Yêu cầu nhân viên kiểm tra lại</button>
              ` : ''}
            </div>
          </div>
        `;
      }

      html += `
        <div style="font-size:0.8rem;margin-top:0.75rem;">
          <strong>Lịch sử đối soát MISA (${reconciliations.length}):</strong>
          ${reconciliations.length === 0 ? '<div style="color:var(--text-secondary);">Chưa có lượt đối soát nào.</div>' : reconciliations.map(rec => `
            <div style="padding:0.45rem 0;border-bottom:1px solid var(--border-hairline);">
              <div>
                [<strong>${escapeHtml(rec.outcome)}</strong> • ${escapeHtml(rec.conclusionScope)}] Rev ${rec.revision}
                — Nguồn MISA lúc ${escapeHtml(formatVietnamTime(rec.sourceReadFinishedAt))}
                (Publish: <code>${escapeHtml(rec.publishStatus)}</code>)
              </div>
              <div>${escapeHtml(rec.summaryMessage)}</div>
              ${rec.misaVoucherCode ? `<div style="font-size:0.74rem;color:var(--text-secondary);">Mã phiếu (admin nhập): <code>${escapeHtml(rec.misaVoucherCode)}</code></div>` : ''}
              ${rec.adminNote ? `<div style="font-size:0.74rem;color:var(--text-secondary);">Ghi chú: ${escapeHtml(rec.adminNote)}</div>` : ''}
            </div>
          `).join('')}
        </div>
      `;

      html += `
        <div style="font-size:0.8rem;margin-top:0.75rem;">
          <strong>Lịch sử duyệt (${reviews.length}):</strong>
          ${reviews.length === 0 ? '<div style="color:var(--text-secondary);">Chưa có lượt duyệt nào.</div>' : reviews.map(rv => `
            <div style="padding:0.35rem 0;border-bottom:1px solid var(--border-hairline);">
              [${escapeHtml(formatVietnamTime(rv.reviewedAt))}] <strong>${escapeHtml(rv.reviewerUsername)}</strong> → ${escapeHtml(statusLabel(rv.newStatus))} (Rev ${rv.revision})
              ${rv.reason ? `<br>Lý do/Ghi chú: ${escapeHtml(rv.reason)}` : ''}
            </div>
          `).join('')}
        </div>
        <div style="font-size:0.8rem;margin-top:0.65rem;">
          <strong>Lịch sử phiên bản (${revisions.length}):</strong>
          ${revisions.map(rev => `
            <div style="padding:0.35rem 0;border-bottom:1px solid var(--border-hairline);">
              Rev ${rev.revision} (${escapeHtml(formatVietnamTime(rev.submittedAt))}): ${renderPayloadText(rev.reportType, rev.payload)}
            </div>
          `).join('')}
        </div>
      `;

      reviewModalBody.innerHTML = html;

      reviewModalBody.querySelectorAll('button[data-review-action]').forEach(btn => {
        btn.addEventListener('click', () => submitAdminReview(r.id, r.currentRevision, btn.dataset.reviewAction));
      });

      const btnTriggerReconcile = document.getElementById('btnTriggerReconcile');
      if (btnTriggerReconcile) {
        let currentIdemKey = `rec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        btnTriggerReconcile.addEventListener('click', async () => {
          const fb = document.getElementById('reconcileFeedback');
          const confirmed = document.getElementById('chkAdminConfirmedMisa')?.checked;
          const misaDtRaw = document.getElementById('misaUpdatedAtInput')?.value;
          const voucherCode = document.getElementById('misaVoucherInput')?.value.trim() || '';
          const note = document.getElementById('misaAdminNoteInput')?.value.trim() || '';

          if (fb) fb.style.display = 'none';
          if (!confirmed) {
            if (fb) {
              fb.textContent = 'Vui lòng tick xác nhận đã thao tác kiểm kê trực tiếp trên MISA.';
              fb.className = 'feedback-banner error';
              fb.style.display = 'block';
            }
            return;
          }

          btnTriggerReconcile.disabled = true;
          btnTriggerReconcile.textContent = 'Đang gửi yêu cầu...';
          try {
            const misaDate = misaDtRaw ? new Date(misaDtRaw) : new Date();
            const res = await fetch(`/api/admin/stock-reports/${encodeURIComponent(r.id)}/reconcile`, {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json',
                'x-csrf-token': csrfToken,
                'x-idempotency-key': currentIdemKey
              },
              body: JSON.stringify({
                idempotencyKey: currentIdemKey,
                expectedRevision: r.currentRevision,
                adminConfirmedMisa: true,
                misaUpdatedAt: misaDate.toISOString(),
                voucherCode,
                note
              })
            });
            const jData = await res.json().catch(() => ({}));
            if (!res.ok || !jData.success) {
              if (fb) {
                fb.textContent = jData.message || 'Không thể tạo job đối soát.';
                fb.className = 'feedback-banner error';
                fb.style.display = 'block';
              }
              if (res.status === 409 && jData.jobId) {
                startReconcileJobPolling(jData.jobId, r.id);
              }
              btnTriggerReconcile.disabled = false;
              btnTriggerReconcile.textContent = 'Đã cập nhật MISA — đồng bộ & đối soát';
              return;
            }
            currentIdemKey = `rec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            if (jData.job && jData.job.id) {
              startReconcileJobPolling(jData.job.id, r.id);
            }
          } catch (e) {
            if (fb) {
              fb.textContent = 'Lỗi kết nối: ' + e.message;
              fb.className = 'feedback-banner error';
              fb.style.display = 'block';
            }
            btnTriggerReconcile.disabled = false;
            btnTriggerReconcile.textContent = 'Đã cập nhật MISA — đồng bộ & đối soát';
          }
        });
      }

      const btnRecheckAfterMismatch = document.getElementById('btnRecheckAfterMismatch');
      if (btnRecheckAfterMismatch) {
        btnRecheckAfterMismatch.addEventListener('click', async () => {
          const reason = window.prompt('Nhập lý do yêu cầu nhân viên kiểm tra lại:');
          if (!reason || !reason.trim()) return;
          await submitAdminReview(r.id, r.currentRevision, 'needs_recheck', reason.trim());
        });
      }

      if (latestJob && (latestJob.status === 'queued' || latestJob.status === 'running')) {
        startReconcileJobPolling(latestJob.id, r.id);
      } else if (latestJob) {
        renderJobStatusBox(latestJob);
      }
    } catch (err) {
      reviewModalBody.innerHTML = '<div class="empty-state">Lỗi kết nối máy chủ.</div>';
    }
  }

  function renderJobStatusBox(job) {
    const box = document.getElementById('reconcileJobStatusBox');
    if (!box || !job) return;
    const stageMap = {
      queued: job.shopOfflineHint ? 'Chờ máy shop xử lý (máy shop đang offline hoặc bận)...' : 'Đang chờ máy shop nhận việc...',
      reading_misa: 'Máy shop đang đọc tồn kho mới từ MISA...',
      publishing_web: 'Đang cập nhật tồn kho lên web & Cloudflare...',
      reconciling: 'Đang đối soát số liệu...',
      completed: 'Hoàn tất đồng bộ & đối soát.',
      auth_required: 'Token MISA hết hạn tại máy shop — vui lòng mở MShopKeeper trên máy shop để làm mới.',
      failed: 'Tác vụ đối soát thất bại.'
    };
    const msg = stageMap[job.stage] || job.status;
    box.innerHTML = `
      <div class="notice-box" style="margin-bottom:0;">
        <strong>Job ${escapeHtml(job.jobCode)} (${escapeHtml(job.status)}):</strong> ${escapeHtml(msg)}
        ${job.errorMessage ? `<div style="margin-top:0.25rem;color:#fca5a5;">${escapeHtml(job.errorMessage)}</div>` : ''}
      </div>
    `;
  }

  function startReconcileJobPolling(jobId, reportId) {
    stopJobPolling();
    const poll = async () => {
      try {
        const res = await fetch(`/api/admin/reconciliation-jobs/${encodeURIComponent(jobId)}`, {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store'
        });
        if (!res.ok) return;
        const data = await res.json().catch(() => ({}));
        if (!data.success || !data.job) return;
        renderJobStatusBox(data.job);
        if (['succeeded', 'failed', 'cancelled', 'expired'].includes(data.job.status)) {
          stopJobPolling();
          await Promise.all([loadReportsList(), openReportDetail(reportId)]);
        }
      } catch (e) {}
    };
    poll();
    activeJobPollTimer = setInterval(poll, 2000);
  }

  async function submitAdminReview(reportId, expectedRevision, action, overrideReason = null) {
    const reasonEl = document.getElementById('adminReviewReason');
    const fbEl = document.getElementById('reviewActionFeedback');
    const reason = overrideReason !== null ? overrideReason : (reasonEl ? reasonEl.value.trim() : '');

    if (fbEl) fbEl.style.display = 'none';
    if ((action === 'needs_recheck' || action === 'rejected') && !reason) {
      if (fbEl) {
        fbEl.textContent = 'Vui lòng nhập lý do trước khi gửi.';
        fbEl.className = 'feedback-banner error';
        fbEl.style.display = 'block';
      }
      return;
    }

    const buttons = reviewModalBody.querySelectorAll('button[data-review-action]');
    buttons.forEach(b => { b.disabled = true; });

    try {
      const res = await fetch(`/api/admin/stock-reports/${encodeURIComponent(reportId)}/review`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': csrfToken
        },
        body: JSON.stringify({ action, reason, expectedRevision })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        if (fbEl) {
          fbEl.textContent = data.message || 'Không thể xử lý báo cáo.';
          fbEl.className = 'feedback-banner error';
          fbEl.style.display = 'block';
        }
        if (res.status === 409) {
          await loadReportsList();
        }
        buttons.forEach(b => { b.disabled = false; });
        return;
      }

      await Promise.all([loadReportsList(), openReportDetail(reportId)]);
    } catch (err) {
      if (fbEl) {
        fbEl.textContent = 'Lỗi kết nối: ' + err.message;
        fbEl.className = 'feedback-banner error';
        fbEl.style.display = 'block';
      }
      buttons.forEach(b => { b.disabled = false; });
    }
  }

  btnCloseReviewModal.addEventListener('click', () => { stopJobPolling(); reviewModal.style.display = 'none'; });
  reviewModalBackdrop.addEventListener('click', () => { stopJobPolling(); reviewModal.style.display = 'none'; });

  document.getElementById('reportViews').addEventListener('click', event => {
    const button = event.target.closest('button[data-report-view]');
    if (!button || button.dataset.reportView === reportView) return;
    reportView = button.dataset.reportView;
    currentPage = 1; filterStatus.value = 'all';
    filterStatus.hidden = reportView !== 'open';
    document.querySelectorAll('[data-report-view]').forEach(tab => tab.setAttribute('aria-pressed', String(tab === button)));
    document.getElementById('reportViewDescription').textContent = {
      open: 'Báo cáo chờ duyệt, cần kiểm tra lại hoặc chưa đối soát MISA khớp.',
      completed: 'Báo cáo đã đối soát MISA khớp. Giữ lại để xem lịch sử, không đưa vào danh sách chờ kiểm kê.',
      rejected: 'Báo cáo đã bị từ chối. Mở chi tiết để xem lý do và lịch sử xử lý.'
    }[reportView];
    loadReportsList();
  });

  filterQuery.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { currentPage = 1; loadReportsList(); }, 250);
  });
  [filterStatus, filterType, filterFromDate, filterToDate].forEach(el => {
    el.addEventListener('change', () => { currentPage = 1; loadReportsList(); });
  });
  btnRefreshList.addEventListener('click', loadReportsList);
  btnPrevPage.addEventListener('click', () => { if (currentPage > 1) { currentPage--; loadReportsList(); } });
  btnNextPage.addEventListener('click', () => { if (currentPage < totalPages) { currentPage++; loadReportsList(); } });

  btnAdminLogout.addEventListener('click', async () => {
    await fetch('/api/staff-auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrfToken },
      body: '{}'
    }).catch(() => {});
    window.location.href = '/';
  });

  (async () => {
    const ok = await verifyAdminSession();
    if (ok) {
      await loadReportsList();
    }
  })();
});
