"""VendorFlow AI — Streamlit entrypoint for vendor onboarding and review."""

import json
import secrets
import uuid
from datetime import datetime, timedelta
from html import escape as html_escape
from urllib.parse import urlencode

import pandas as pd
import streamlit as st

from vendorflow import (
    COUNTRY_OPTIONS,
    ROLE_ADMIN,
    ROLE_APPROVER,
    ROLE_VENDOR,
    UPLOADS,
)
from vendorflow.auth import (
    bootstrap_admin,
    check_login_lockout,
    consume_password_reset,
    create_invitation,
    create_password_reset,
    create_staff_invitation,
    find_active_invitation_by_email,
    find_invitation,
    find_password_reset,
    find_staff_invitation,
    format_actor,
    hash_token,
    notify_approver,
    password_digest,
    password_matches,
    record_login_attempt,
    resend_staff_invitation,
    resend_vendor_invitation,
    revoke_vendor_invitation,
)
from vendorflow.config import app_base_url, send_email
from vendorflow.db import (
    add_vendor_comment,
    audit,
    db,
    delete_vendor_draft,
    load_vendor_comments,
    load_vendor_draft,
    load_vendors,
    save_vendor_draft,
    save_vendor_submission,
)
from vendorflow.documents import (
    compare_documents,
    extract_identifiers,
    extract_text,
    resolve_stored_document,
)
from vendorflow.excel_utils import (
    excel_template,
    invitation_template,
    parse_excel_prefill,
    parse_invitation_workbook,
)
from vendorflow.styles import BRAND_MARKUP, GLOBAL_CSS, VENDOR_TABLE_CSS
from vendorflow.ui import (
    format_pending_age,
    format_table_timestamps,
    format_timestamp,
    render_auth_header,
    render_internal_navigation,
    render_overview_metrics,
    render_paginated_dataframe,
    render_pill_html,
    render_vendor_navigation,
    render_vendor_table,
)
from vendorflow.validation import clean, is_valid_email, route_role, validate

UPLOADS.mkdir(exist_ok=True)
st.set_page_config(
    page_title="VendorFlow AI",
    page_icon="🧩",
    layout="wide",
    initial_sidebar_state="collapsed",
)


def render_staff_activation(con, staff_token):
    _, center, _ = st.columns([1, 1.45, 1])
    with center:
        render_auth_header("Activate your account", "Set a password to join your VendorFlow workspace.")
        staff_invite = find_staff_invitation(con, staff_token)
        if not staff_invite:
            st.error(
                "This staff invitation link is invalid, expired, or already used. "
                "Ask an Admin to send a new invitation."
            )
            st.stop()
        st.write(f"Welcome, {staff_invite['name']}. Your assigned role is **{staff_invite['role']}**.")
        with st.form("activate_staff_account"):
            new_password = st.text_input("Create password (12 or more characters)", type="password")
            confirm_password = st.text_input("Confirm password", type="password")
            activate = st.form_submit_button("Activate account", type="primary", use_container_width=True)
    if activate:
        if len(new_password) < 12:
            st.error("Choose a password with at least 12 characters.")
        elif new_password != confirm_password:
            st.error("The passwords do not match.")
        else:
            salt, digest = password_digest(new_password)
            con.execute(
                """UPDATE internal_users
                   SET status='Active',password_salt=?,password_hash=?,
                       invite_token_hash=NULL,invite_expires_at=NULL
                   WHERE id=?""",
                (salt, digest, staff_invite["id"]),
            )
            con.commit()
            audit(
                con,
                "USER:" + staff_invite["id"],
                staff_invite["email"],
                "Internal account activated",
                "Password set from one-time invitation link.",
            )
            st.success("Your account is active. Return to the VendorFlow sign-in page to continue.")
            st.query_params.clear()
            st.rerun()
    st.stop()


def render_password_reset(con, reset_token):
    _, center, _ = st.columns([1, 1.45, 1])
    with center:
        render_auth_header("Reset your password", "Choose a new password for your VendorFlow account.")
        reset_user = find_password_reset(con, reset_token)
        if not reset_user:
            st.error("This password reset link is invalid, expired, or already used. Ask an Admin to issue a new link.")
            st.stop()
        st.write(f"Resetting password for **{reset_user['email']}**.")
        with st.form("reset_staff_password"):
            new_password = st.text_input("New password (12 or more characters)", type="password")
            confirm_password = st.text_input("Confirm new password", type="password")
            submit_reset = st.form_submit_button("Update password", type="primary", use_container_width=True)
        if submit_reset:
            if len(new_password) < 12:
                st.error("Choose a password with at least 12 characters.")
            elif new_password != confirm_password:
                st.error("The passwords do not match.")
            else:
                consume_password_reset(con, reset_user["id"], new_password, reset_user["email"])
                st.success("Your password has been updated. Return to the sign-in page to continue.")
                st.query_params.clear()
                st.rerun()
    st.stop()


def render_public_vendor_auth(con):
    _, center, _ = st.columns([1, 1.45, 1])
    with center:
        render_auth_header(
            "Vendor registration portal",
            "Create a vendor account or sign in to complete and view your registration.",
        )
        signup_tab, signin_tab = st.tabs(["Create vendor account", "Sign in"])
    with signup_tab:
        with st.form("public_vendor_signup"):
            signup_name = st.text_input("Your name *")
            signup_email = st.text_input("Email address *", autocomplete="email")
            signup_password = st.text_input("Create password (12 or more characters) *", type="password")
            signup_confirm = st.text_input("Confirm password *", type="password")
            signup_clicked = st.form_submit_button(
                "Create account and continue", type="primary", use_container_width=True
            )
        if signup_clicked:
            normalized_email = signup_email.strip().lower()
            if not signup_name.strip() or not is_valid_email(normalized_email):
                st.error("Enter your name and a valid email address.")
            elif len(signup_password) < 12:
                st.error("Choose a password with at least 12 characters.")
            elif signup_password != signup_confirm:
                st.error("The passwords do not match.")
            elif con.execute(
                "SELECT 1 FROM vendor_accounts WHERE lower(email)=?", (normalized_email,)
            ).fetchone():
                st.error("An account already exists for this email. Use the Sign in tab.")
            else:
                account_id = "VACT-" + uuid.uuid4().hex[:8].upper()
                invitation_id = "INV-" + uuid.uuid4().hex[:8].upper()
                raw_token = secrets.token_urlsafe(32)
                now = datetime.now().isoformat(timespec="seconds")
                salt, digest = password_digest(signup_password)
                con.execute(
                    """INSERT INTO invitations
                       (id,company_name,contact_name,contact_email,token_hash,created_at,expires_at,status,vendor_id,request_note)
                       VALUES(?,?,?,?,?,?,?,?,?,?)""",
                    (
                        invitation_id, "", signup_name.strip(), normalized_email, hash_token(raw_token),
                        now, (datetime.now() + timedelta(days=3650)).isoformat(timespec="seconds"),
                        "Invited", None, None,
                    ),
                )
                con.execute(
                    """INSERT INTO vendor_accounts
                       (id,name,email,password_salt,password_hash,invitation_id,created_at)
                       VALUES(?,?,?,?,?,?,?)""",
                    (account_id, signup_name.strip(), normalized_email, salt, digest, invitation_id, now),
                )
                con.commit()
                audit(
                    con,
                    invitation_id,
                    normalized_email,
                    "Vendor account created",
                    "Self-registration from the universal vendor portal link.",
                )
                st.session_state.vendor_account_id = account_id
                st.rerun()
    with signin_tab:
        with st.form("public_vendor_login"):
            vendor_login_email = st.text_input("Email address", autocomplete="username")
            vendor_login_password = st.text_input("Password", type="password", autocomplete="current-password")
            vendor_login_clicked = st.form_submit_button("Sign in", type="primary", use_container_width=True)
        if vendor_login_clicked:
            lock_seconds = check_login_lockout(con, "vendor", vendor_login_email)
            if lock_seconds > 0:
                minutes = max(1, (lock_seconds + 59) // 60)
                st.error(f"Too many failed attempts. Please wait about {minutes} minute(s) before trying again.")
                st.stop()
            matched_vendor = con.execute(
                "SELECT id,password_salt,password_hash FROM vendor_accounts WHERE lower(email)=lower(?)",
                (vendor_login_email.strip(),),
            ).fetchone()
            if matched_vendor and password_matches(
                vendor_login_password, matched_vendor["password_salt"], matched_vendor["password_hash"]
            ):
                record_login_attempt(con, "vendor", vendor_login_email, True)
                st.session_state.vendor_account_id = matched_vendor["id"]
                st.rerun()
            record_login_attempt(con, "vendor", vendor_login_email, False)
            st.error("Email or password is incorrect.")
    st.stop()


def render_submitted_vendor_status(con, current_invite):
    submitted_vendor = con.execute("SELECT * FROM vendors WHERE id=?", (current_invite["vendor_id"],)).fetchone()
    public_status = {
        "Approved": "Approved",
        "Pending": "Under review",
        "Rejected": "Not approved",
    }.get(submitted_vendor["status"] if submitted_vendor else "", "Received")
    st.subheader("Your vendor registration")
    status_col, next_col = st.columns([1, 3])
    with status_col.container(border=True):
        st.caption("CURRENT STATUS")
        pill_label = "Approved" if public_status == "Approved" else None
        st.markdown(
            f"<div style='margin-top:0.35rem'>{render_pill_html(public_status, label_override=pill_label)}</div>",
            unsafe_allow_html=True,
        )
    with next_col.container(border=True):
        st.markdown("#### Next step")
        if public_status == "Approved":
            st.write("Your registration is approved. Procurement will contact you if anything else is needed.")
        elif public_status == "Under review":
            st.write(
                "Procurement is reviewing your submission. "
                "If more information is needed, they will email you an update link."
            )
        elif public_status == "Not approved":
            st.write("Your registration is not approved at this time. Contact the procurement team for next steps.")
        else:
            st.write("Your submission has been received.")
    if submitted_vendor:
        st.markdown("### Details you submitted")

        def _detail_card_html(title, items):
            cells = []
            for label, field, full in items:
                raw_val = submitted_vendor[field] if submitted_vendor[field] else "—"
                cls = "vf-detail-item vf-detail-item-full" if full else "vf-detail-item"
                cells.append(
                    f'<div class="{cls}">'
                    f'<div class="vf-detail-label">{html_escape(label)}</div>'
                    f'<div class="vf-detail-value">{html_escape(str(raw_val))}</div>'
                    f"</div>"
                )
            return (
                f'<div class="vf-detail-card">'
                f'<div class="vf-detail-title">{html_escape(title)}</div>'
                f'<div class="vf-detail-grid">{"".join(cells)}</div>'
                f"</div>"
            )

        company_col, bank_col = st.columns(2, gap="medium")
        company_col.markdown(
            _detail_card_html(
                "Company and contact",
                [
                    ("Registered company", "company_name", False),
                    ("Contact person", "contact_name", False),
                    ("Email", "email", False),
                    ("Country", "country", False),
                    ("Tax registration ID", "tax_id", False),
                    ("PAN", "pan", False),
                    ("Registered address", "address", True),
                ],
            ),
            unsafe_allow_html=True,
        )
        bank_col.markdown(
            _detail_card_html(
                "Banking details",
                [
                    ("Bank", "bank_name", False),
                    ("Account holder", "account_name", False),
                    ("Account number", "account_number", False),
                    ("IFSC", "ifsc", False),
                ],
            ),
            unsafe_allow_html=True,
        )
        st.markdown("#### Documents received")
        submitted_docs = json.loads(submitted_vendor["documents"] or "[]")
        if submitted_docs and isinstance(submitted_docs[0], dict):
            st.markdown(VENDOR_TABLE_CSS, unsafe_allow_html=True)
            with st.container(border=True):
                doc_widths = [2.4, 2.8, 1.1, 1.1]
                header_template = " ".join(f"{w}fr" for w in doc_widths)
                st.markdown(
                    f"<div class='vendor-records-header' style='grid-template-columns:{header_template}'>"
                    "<span>Document</span><span>File</span><span>Status</span><span>Action</span></div>",
                    unsafe_allow_html=True,
                )
                for index, doc in enumerate(submitted_docs):
                    c_type, c_file, c_status, c_dl = st.columns(doc_widths, gap="small", vertical_alignment="center")
                    c_type.write(doc.get("type", "Supporting document"))
                    c_file.write(doc.get("filename", "—"))
                    c_status.markdown(render_pill_html("Received"), unsafe_allow_html=True)
                    stored_path = resolve_stored_document(doc.get("stored_as"))
                    if stored_path and stored_path.is_file():
                        c_dl.download_button(
                            "Download",
                            stored_path.read_bytes(),
                            file_name=doc.get("filename", "supporting_document"),
                            key=f"vendor_submitted_doc_{index}",
                            use_container_width=True,
                        )
                    else:
                        c_dl.caption("—")
                    if index < len(submitted_docs) - 1:
                        st.markdown("<hr style='margin:0.15rem 0; opacity:0.22'>", unsafe_allow_html=True)
        elif submitted_docs:
            st.write(", ".join(str(doc) for doc in submitted_docs))
        else:
            st.info("No supporting documents were attached to this submission.")
        st.caption("Your submission is private to your account. Contact our procurement team if you need to make changes.")
    st.stop()


def render_internal_login(con):
    _, sign_in_center, _ = st.columns([1, 1.45, 1])
    with sign_in_center:
        render_auth_header("Sign in to your workspace", "Sign in with your active staff account.")
        if (
            con.execute(
                "SELECT COUNT(*) FROM internal_users WHERE role=? AND status='Active'", (ROLE_ADMIN,)
            ).fetchone()[0]
            == 0
        ):
            st.error("The first Admin account is not set up. Configure the bootstrap Admin details and restart VendorFlow.")
            st.stop()
        with st.form("internal_login"):
            login_email = st.text_input("Work email", autocomplete="username")
            login_password = st.text_input("Password", type="password", autocomplete="current-password")
            login_clicked = st.form_submit_button("Sign in", type="primary", use_container_width=True)
    if login_clicked:
        lock_seconds = check_login_lockout(con, "internal", login_email)
        if lock_seconds > 0:
            minutes = max(1, (lock_seconds + 59) // 60)
            st.error(f"Too many failed sign-in attempts. Wait about {minutes} minute(s) and try again.")
            st.stop()
        matched = con.execute(
            "SELECT id,password_salt,password_hash FROM internal_users WHERE lower(email)=lower(?) AND status='Active'",
            (login_email.strip(),),
        ).fetchone()
        if matched and password_matches(login_password, matched["password_salt"], matched["password_hash"]):
            record_login_attempt(con, "internal", login_email, True)
            con.execute(
                "UPDATE internal_users SET last_login=? WHERE id=?",
                (datetime.now().isoformat(timespec="seconds"), matched["id"]),
            )
            con.commit()
            st.session_state.internal_user_id = matched["id"]
            st.rerun()
        record_login_attempt(con, "internal", login_email, False)
        st.error("Email or password is incorrect.")
    st.stop()


def render_invite_vendor(con, actor):
    st.subheader("Invite vendors to register")
    st.write(
        "Invite one vendor or upload an Excel workbook to invite a group. "
        "Every vendor receives a unique link to their own registration form."
    )
    public_vendor_url = f"{app_base_url()}/?vendor=1"
    with st.container(border=True):
        st.markdown("#### Universal vendor registration link")
        st.write(
            "Share this reusable link with vendors. Each vendor creates an account with their own "
            "email and password, then completes their private registration form."
        )
        st.code(public_vendor_url, language=None)
        st.caption("This link does not expire. Vendors can only access the registration connected to their own account.")
    st.markdown("#### Invite one vendor")
    with st.form("invite_vendor_form"):
        invite_company = st.text_input("Vendor company name *")
        invite_contact = st.text_input("Vendor contact name *")
        invite_email = st.text_input("Vendor email address *")
        invite_submitted = st.form_submit_button("Send registration invitation", type="primary")
    if invite_submitted:
        if not invite_company.strip() or not invite_contact.strip() or not is_valid_email(invite_email):
            st.error("Enter a company, contact name, and valid email address.")
        else:
            existing_invite = find_active_invitation_by_email(con, invite_email)
            if existing_invite:
                st.warning(
                    f"An active invitation ({existing_invite['id']} · {existing_invite['status']}) "
                    f"already exists for {invite_email.strip()}. Use Manage active invitations below to resend or revoke it."
                )
            else:
                result = create_invitation(con, invite_company, invite_contact, invite_email, actor)
                if result["sent"]:
                    st.success(f"Invitation email sent to {result['email']}.")
                else:
                    st.warning(f"Invitation saved, but email was not sent. {result['note']}")
                st.markdown("**Invitation link**")
                st.code(result["link"], language=None)
                st.caption("The link expires in seven days and can be used for this vendor's registration.")
                with st.expander("Email preview"):
                    st.text(result["body"])
    st.markdown("#### Invite multiple vendors from Excel")
    st.write(
        "Download the template, add one vendor per row, then upload it here. "
        "VendorFlow checks all rows before sending invitations."
    )
    st.download_button(
        "Download bulk invitation template",
        invitation_template(),
        "vendorflow_bulk_invitations.xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    bulk_file = st.file_uploader("Upload completed invitation workbook", type=["xlsx"], key="bulk_invitation_file")
    preview_vendors = None
    duplicate_emails = set()
    skip_duplicates = True
    if bulk_file:
        try:
            preview_vendors = parse_invitation_workbook(bulk_file)
            for vendor in preview_vendors:
                if find_active_invitation_by_email(con, vendor["email"]):
                    duplicate_emails.add(vendor["email"].casefold())
            preview_df = pd.DataFrame([
                {
                    "Company": v["company"],
                    "Contact": v["contact"],
                    "Email": v["email"],
                    "Check": "Already invited" if v["email"].casefold() in duplicate_emails else "New",
                }
                for v in preview_vendors
            ])
            render_paginated_dataframe(preview_df, "bulk_invitation_preview")
            if duplicate_emails:
                st.warning(f"{len(duplicate_emails)} email(s) already have an active invitation or submission.")
                skip_duplicates = st.checkbox("Skip emails with an existing active invitation", value=True, key="skip_dup_bulk_invites")
            ready_count = len([v for v in preview_vendors if not (skip_duplicates and v["email"].casefold() in duplicate_emails)])
            st.caption(f"Ready to create {ready_count} unique invitation(s).")
        except Exception as exc:
            st.error(f"Could not read invitation workbook: {exc}")
    to_create = [
        v for v in (preview_vendors or [])
        if not (skip_duplicates and v["email"].casefold() in duplicate_emails)
    ]
    if st.button(
        "Create and email all invitations",
        type="primary",
        disabled=not to_create,
        key="send_bulk_invitations",
    ):
        results = [
            create_invitation(con, vendor["company"], vendor["contact"], vendor["email"], actor)
            for vendor in to_create
        ]
        st.success(f"Created {len(results)} invitation(s).")
        render_paginated_dataframe(
            pd.DataFrame([
                {
                    "Company": x["company"],
                    "Email": x["email"],
                    "Email status": "Sent" if x["sent"] else x["note"],
                    "Invitation link": x["link"] if not x["sent"] else "Sent by email",
                }
                for x in results
            ]),
            "bulk_invitation_results",
        )
    invitations = pd.read_sql_query(
        "SELECT id,company_name,contact_email,created_at,expires_at,status FROM invitations ORDER BY created_at DESC",
        con,
    )
    if not invitations.empty:
        st.markdown("**Recent invitations**")
        invitation_view = invitations.rename(columns={
            "id": "Invitation ID", "company_name": "Company", "contact_email": "Email",
            "created_at": "Invited", "expires_at": "Expires", "status": "Status",
        })
        invitation_view = format_table_timestamps(invitation_view, ["Invited", "Expires"])
        render_paginated_dataframe(invitation_view, "recent_invitations")

        actionable = invitations[invitations["status"].isin(["Invited", "Action requested"])]
        if not actionable.empty:
            with st.container(border=True):
                st.markdown("#### Manage active invitations")
                inv_options = {
                    f"{row['id']} · {row['company_name'] or 'Self-registered'} · {row['contact_email']} ({row['status']})": row["id"]
                    for row in actionable.to_dict("records")
                }
                chosen_label = st.selectbox("Select invitation", list(inv_options), key="manage_invite_choice")
                chosen_id = inv_options[chosen_label]
                resend_col, revoke_col = st.columns(2)
                if resend_col.button("Resend invitation", key="btn_resend_vendor_invite", use_container_width=True):
                    res = resend_vendor_invitation(con, chosen_id, actor)
                    if res:
                        if res["sent"]:
                            st.success(f"Refreshed invitation emailed to {res['email']}.")
                        else:
                            st.warning(f"Invitation refreshed (expires in 7 days), email not sent: {res['note']}")
                        st.code(res["link"], language=None)
                if revoke_col.button("Revoke invitation", key="btn_revoke_vendor_invite", use_container_width=True):
                    if revoke_vendor_invitation(con, chosen_id, actor):
                        st.warning(f"Invitation {chosen_id} revoked. Its link can no longer be used.")
                        st.rerun()


def render_overview(con):
    df = load_vendors(con)
    total = len(df)
    onboarded = int((df.status == "Approved").sum()) if total else 0
    in_onboarding = int((df.status == "Pending").sum()) if total else 0
    needs_attention = int((df.status == "Rejected").sum()) if total else 0
    st.markdown("## Vendor Onboarding Dashboard")
    st.caption("Track vendor onboarding progress, recent activity, and team status.")
    render_overview_metrics(total, in_onboarding, onboarded, needs_attention)
    st.markdown('<div style="height:1.15rem"></div>', unsafe_allow_html=True)
    if not total:
        st.info("No vendors yet. Invite a vendor to begin onboarding.")
        return
    chart_col, activity_col = st.columns([1, 1.25], gap="medium")
    with chart_col.container(border=True, key="dashboard_progress_panel"):
        st.markdown("#### Onboarding Progress")
        onboarded_pct = onboarded / total
        onboarding_pct = in_onboarding / total
        attention_pct = needs_attention / total
        donut_col, legend_col = st.columns([1.1, 1.25], vertical_alignment="center")
        chart_data = pd.DataFrame({
            "Status": ["Onboarded", "In Onboarding", "Needs Attention"],
            "Count": [onboarded, in_onboarding, needs_attention],
        })
        donut_spec = {
            "layer": [
                {
                    "mark": {"type": "arc", "innerRadius": 64, "outerRadius": 92, "stroke": "#ffffff", "strokeWidth": 2},
                    "encoding": {
                        "theta": {"field": "Count", "type": "quantitative", "stack": True},
                        "color": {
                            "field": "Status",
                            "type": "nominal",
                            "scale": {
                                "domain": ["Onboarded", "In Onboarding", "Needs Attention"],
                                "range": ["#3f9b59", "#6f42c1", "#e5484d"],
                            },
                            "legend": None,
                        },
                        "tooltip": [
                            {"field": "Status", "type": "nominal", "title": "Status"},
                            {"field": "Count", "type": "quantitative", "title": "Vendors"},
                        ],
                    },
                },
                {
                    "data": {"values": [{"label": f"{onboarded_pct:.0%}"}]},
                    "mark": {"type": "text", "fontSize": 21, "fontWeight": "bold", "color": "#252033", "tooltip": False},
                    "encoding": {"text": {"field": "label", "type": "nominal"}},
                },
                {
                    "data": {"values": [{"label": "Onboarded"}]},
                    "mark": {"type": "text", "fontSize": 10, "dy": 17, "color": "#534e5e", "tooltip": False},
                    "encoding": {"text": {"field": "label", "type": "nominal"}},
                },
            ],
            "width": 230,
            "height": 230,
            "view": {"stroke": None},
            "config": {"background": "#ffffff"},
        }
        with donut_col:
            st.vega_lite_chart(chart_data, donut_spec, use_container_width=True, key="onboarding_progress_chart")
        with legend_col:
            st.markdown(
                f"""
                <div style="display:flex;flex-direction:column;gap:1rem;font-size:0.94rem;color:#302740;padding:0.5rem 0.2rem">
                  <div style="display:flex;align-items:center;gap:0.4rem"><span style="color:#3f9b59;font-size:1.05rem;font-weight:700">✓</span><span>Onboarded ({onboarded})</span><b style="margin-left:auto">{onboarded_pct:.0%}</b></div>
                  <div style="display:flex;align-items:center;gap:0.4rem"><span style="color:#6f42c1;font-size:1.05rem">➜</span><span>In Onboarding ({in_onboarding})</span><b style="margin-left:auto">{onboarding_pct:.0%}</b></div>
                  <div style="display:flex;align-items:center;gap:0.4rem"><span style="color:#e5484d;font-size:1.05rem">⚠</span><span>Needs Attention ({needs_attention})</span><b style="margin-left:auto">{attention_pct:.0%}</b></div>
                </div>
                """,
                unsafe_allow_html=True,
            )
    with activity_col.container(border=True, key="dashboard_activity_panel"):
        st.markdown("#### Recent Activity")
        events = con.execute(
            """SELECT a.timestamp, a.action, v.company_name, v.status
               FROM audit a JOIN vendors v ON v.id=a.vendor_id
               ORDER BY a.timestamp DESC, a.id DESC LIMIT 4"""
        ).fetchall()
        event_icons = {
            "check": '<svg class="activity-icon" viewBox="0 0 24 24" style="color:#3f9b59"><path d="m4.5 12.5 5 5 10-11"/></svg>',
            "document": '<svg class="activity-icon" viewBox="0 0 24 24" style="color:#6f42c1"><path d="M7 3h7l4 4v14H7zM14 3v5h5M10 13h5M10 17h5"/></svg>',
            "arrow": '<svg class="activity-icon" viewBox="0 0 24 24" style="color:#6f42c1"><path d="M4 12h15M13 5l7 7-7 7"/></svg>',
            "warning": '<svg class="activity-icon" viewBox="0 0 24 24" style="color:#e5484d"><path d="M12 3 22 20H2L12 3Z"/><path d="M12 9v5m0 3h.01"/></svg>',
        }
        event_html = []
        for event in events:
            action = event["action"]
            current_status = event["status"]
            if action == "Vendor update requested":
                activity_name, icon_key = "Information requested", "warning"
            elif action == "Registration updated":
                activity_name, icon_key = "Documents received", "document"
            elif action == "Approved vendor" or current_status == "Approved":
                activity_name, icon_key = "Vendor onboarded", "check"
            elif action == "Rejected vendor" or current_status == "Rejected":
                activity_name, icon_key = "Information requested", "warning"
            else:
                activity_name, icon_key = "Onboarding started", "arrow"
            try:
                time_label = datetime.fromisoformat(event["timestamp"]).strftime("%I:%M %p").lstrip("0")
            except (TypeError, ValueError):
                time_label = event["timestamp"] or "—"
            event_html.append(
                f"<tr><td class='activity-time'>{html_escape(str(time_label))}</td>"
                f"<td>{event_icons[icon_key]}{html_escape(activity_name)}</td>"
                f"<td>{html_escape(str(event['company_name'] or '—'))}</td></tr>"
            )
        if event_html:
            st.markdown(
                "<table class='dashboard-activity'><thead><tr><th>Time</th><th>Activity</th><th>Vendor</th></tr></thead><tbody>"
                + "".join(event_html)
                + "</tbody></table>",
                unsafe_allow_html=True,
            )
        else:
            st.info("No onboarding activity has been recorded yet.")


def render_vendor_registration_form(con, current_invite, role, vendor_email):
    if st.session_state.get("active_invite_token_hash") != current_invite["token_hash"]:
        st.session_state["active_invite_id"] = current_invite["id"]
        st.session_state["active_invite_token_hash"] = current_invite["token_hash"]
        draft_data, draft_updated_at = load_vendor_draft(con, current_invite["id"])
        previous = (
            con.execute("SELECT * FROM vendors WHERE id=?", (current_invite["vendor_id"],)).fetchone()
            if current_invite["status"] == "Action requested" and current_invite["vendor_id"]
            else None
        )
        source_map = draft_data if (draft_data and not previous) else None
        initial_values = {
            "company_name": (source_map.get("company_name") if source_map else (previous["company_name"] if previous else current_invite["company_name"])) or "",
            "contact_name": (source_map.get("contact_name") if source_map else (previous["contact_name"] if previous else current_invite["contact_name"])) or "",
            "country": (source_map.get("country") if source_map else (previous["country"] if previous else "India")) or "India",
            "tax_id": (source_map.get("tax_id") if source_map else (previous["tax_id"] if previous else "")) or "",
            "pan": (source_map.get("pan") if source_map else (previous["pan"] if previous else "")) or "",
            "bank_name": (source_map.get("bank_name") if source_map else (previous["bank_name"] if previous else "")) or "",
            "account_name": (source_map.get("account_name") if source_map else (previous["account_name"] if previous else "")) or "",
            "account_number": (source_map.get("account_number") if source_map else (previous["account_number"] if previous else "")) or "",
            "ifsc": (source_map.get("ifsc") if source_map else (previous["ifsc"] if previous else "")) or "",
            "address": (source_map.get("address") if source_map else (previous["address"] if previous else "")) or "",
        }
        if initial_values["country"] not in COUNTRY_OPTIONS:
            initial_values["country"] = "Other"
        for field, value in initial_values.items():
            st.session_state[f"field_{field}"] = value
        st.session_state["loaded_draft_updated_at"] = draft_updated_at if source_map else None
        for upload_key in ("upload_gst", "upload_bank", "upload_company", "excel_prefill_file"):
            st.session_state.pop(upload_key, None)

    st.subheader("Vendor registration")
    st.caption("Complete your company, tax, bank, and supporting document details.")
    if st.session_state.get("loaded_draft_updated_at"):
        st.info(f"Loaded your saved draft from {format_timestamp(st.session_state['loaded_draft_updated_at'])}.")
    if current_invite["status"] == "Action requested":
        st.warning("Procurement requested an update to your registration.")
        st.markdown(f"**Requested update:** {current_invite['request_type'] or 'Registration details'}")
        st.write(current_invite["request_note"] or "Please review your registration and supporting documents.")
        requested_vendor = con.execute(
            "SELECT documents FROM vendors WHERE id=?", (current_invite["vendor_id"],)
        ).fetchone()
        requested_docs = json.loads(requested_vendor["documents"] or "[]") if requested_vendor else []
        if requested_docs:
            st.markdown("**Your previously submitted documents**")
            request_doc_cols = st.columns(min(len(requested_docs), 3))
            for index, doc in enumerate(requested_docs):
                stored_path = resolve_stored_document(doc.get("stored_as") if isinstance(doc, dict) else None)
                if stored_path and stored_path.is_file():
                    request_doc_cols[index % len(request_doc_cols)].download_button(
                        f"View {doc.get('type', 'document')}",
                        stored_path.read_bytes(),
                        file_name=doc.get("filename", "supporting_document"),
                        key=f"vendor_requested_doc_{index}",
                        use_container_width=True,
                    )

    @st.dialog("Import vendor details from Excel")
    def show_excel_dialog():
        st.write(
            "Use the template to enter this vendor's details. Uploading it fills the matching form fields; "
            "nothing is submitted until you review and submit the form."
        )
        st.download_button(
            "Download Excel template",
            excel_template(),
            "vendor_registration_template.xlsx",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            use_container_width=True,
        )
        excel_upload = st.file_uploader("Upload completed Excel template", type=["xlsx"], key="excel_prefill_file")
        if st.button("Fill form fields", disabled=excel_upload is None, key="apply_excel_prefill"):
            try:
                imported = parse_excel_prefill(excel_upload)
                for field, value in imported.items():
                    if field == "country" and value not in COUNTRY_OPTIONS:
                        value = "Other"
                    st.session_state[f"field_{field}"] = value
                st.success(f"Filled {len(imported)} fields from the workbook. Review them before submitting.")
                st.rerun()
            except Exception as exc:
                st.error(f"Could not read this workbook: {exc}")

    @st.dialog("AI document extraction")
    def show_ai_dialog():
        st.write(
            "Upload any readable company, tax, or bank documents. VendorFlow will suggest details it can "
            "identify. Review every suggestion and attach the three required documents in the form before submitting."
        )
        ai_uploads = st.file_uploader(
            "Upload documents for extraction",
            type=["pdf", "png", "jpg", "jpeg"],
            accept_multiple_files=True,
            key="ai_extract_uploads",
        )
        if st.button("Extract details into form", disabled=not ai_uploads, key="apply_ocr_prefill"):
            suggestions = {}
            for upload in ai_uploads:
                text, read_note = extract_text(upload)
                identifiers = extract_identifiers(text)
                if not text:
                    st.warning(f"{upload.name}: {read_note}")
                    continue
                for key, field in (
                    ("company_name", "company_name"), ("address", "address"),
                    ("gstin", "tax_id"), ("pan", "pan"), ("bank_name", "bank_name"),
                    ("account_name", "account_name"), ("account_number", "account_number"),
                    ("ifsc", "ifsc"),
                ):
                    value = identifiers.get(key)
                    if value and field not in suggestions:
                        suggestions[field] = value[0] if isinstance(value, list) else value
            for field, value in suggestions.items():
                st.session_state[f"field_{field}"] = value
            if suggestions:
                st.success("Prefilled: " + ", ".join(suggestions.keys()) + ". Review all values before submitting.")
                st.rerun()
            else:
                st.info("No supported fields were readable. You can enter the details manually.")

    with st.container(border=True):
        required_col, excel_col, ai_col = st.columns([4.1, 1.25, 1.5], vertical_alignment="center")
        required_col.caption("Complete each section. Fields marked * are required.")
        excel_clicked = excel_col.button("Import Excel", key="vendor_excel_import", help="Prefill fields from the Excel template", use_container_width=True)
        ai_clicked = ai_col.button("Extract PDF / OCR", key="vendor_ai_extraction", help="Suggest field values from uploaded documents", use_container_width=True)
        with st.form("vendor_form", border=False):
            with st.container(border=True):
                st.markdown("#### 1. Company and tax information")
                st.caption("Use the registered company details shown on your official documents.")
                company_col, contact_col = st.columns(2)
                company = company_col.text_input("Registered company name *", key="field_company_name")
                contact = contact_col.text_input("Contact person *", key="field_contact_name")
                country_col, tax_col = st.columns(2)
                country = country_col.selectbox("Country *", COUNTRY_OPTIONS, key="field_country")
                tax_id = tax_col.text_input("Tax registration ID *", help="For India, enter GSTIN.", key="field_tax_id")
                address_col, pan_col = st.columns([2, 1])
                address = address_col.text_area("Registered address *", key="field_address", height=90)
                pan = pan_col.text_input("PAN (India, optional)", key="field_pan")
                st.text_input("Invitation email", value=vendor_email, disabled=True)

            with st.container(border=True):
                st.markdown("#### 2. Bank account details")
                st.caption("Enter the account that should be associated with this vendor registration.")
                bank_col, holder_col = st.columns(2)
                bank = bank_col.text_input("Bank name *", key="field_bank_name")
                account_name = holder_col.text_input("Account holder name *", key="field_account_name")
                account_col, ifsc_col = st.columns(2)
                account_number = account_col.text_input("Account number *", key="field_account_number")
                ifsc = ifsc_col.text_input("IFSC (India)", key="field_ifsc")

            with st.container(border=True):
                st.markdown("#### 3. Supporting documents")
                st.caption(
                    "PDF, PNG, or JPG. Documents help procurement complete review; "
                    "missing files may lead to an update request."
                )
                doc1, doc2, doc3 = st.columns(3)
                tax_upload = doc1.file_uploader("GST registration certificate", type=["pdf", "png", "jpg", "jpeg"], key="upload_gst")
                bank_upload = doc2.file_uploader("Bank proof", type=["pdf", "png", "jpg", "jpeg"], key="upload_bank")
                company_upload = doc3.file_uploader("Company registration certificate", type=["pdf", "png", "jpg", "jpeg"], key="upload_company")

            st.caption("Your registration will be reviewed by our procurement team. You will be notified if any updates are needed.")
            draft_col, submit_col = st.columns([1, 2.5])
            draft_saved = draft_col.form_submit_button("Save draft", use_container_width=True)
            submitted = submit_col.form_submit_button("Submit registration", type="primary", use_container_width=True)

    if excel_clicked:
        show_excel_dialog()
    if ai_clicked:
        show_ai_dialog()

    if draft_saved:
        draft_payload = dict(
            company_name=company, contact_name=contact, country=country,
            tax_id=tax_id, pan=pan, bank_name=bank, account_name=account_name,
            account_number=account_number, ifsc=ifsc, address=address,
        )
        saved_at = save_vendor_draft(con, current_invite["id"], draft_payload)
        st.session_state["loaded_draft_updated_at"] = saved_at
        st.success(f"Draft saved at {format_timestamp(saved_at)}. You can finish and submit later.")
        return

    if not submitted:
        return
    required_fields = [
        ("Registered company name", company), ("Contact person", contact), ("Country", country),
        ("Tax registration ID", tax_id), ("Registered address", address), ("Bank name", bank),
        ("Account holder name", account_name), ("Account number", account_number),
    ]
    missing_fields = [label for label, value in required_fields if not str(value or "").strip()]
    if missing_fields:
        st.error("Your registration was not submitted. Complete these required fields: " + ", ".join(missing_fields) + ".")
        st.stop()

    is_update = current_invite["status"] == "Action requested" and bool(current_invite["vendor_id"])
    vendor_id = current_invite["vendor_id"] if is_update else "VEN-" + uuid.uuid4().hex[:8].upper()
    uploaded_docs = {"gst": tax_upload, "bank": bank_upload, "company": company_upload}
    data = dict(
        company_name=company, contact_name=contact, email=vendor_email, country=country,
        tax_id=tax_id, pan=pan, bank_name=bank, account_name=account_name,
        account_number=account_number, ifsc=ifsc, address=address,
    )
    existing_query = "SELECT tax_id FROM vendors WHERE id<>?" if is_update else "SELECT tax_id FROM vendors"
    existing_args = (vendor_id,) if is_update else ()
    existing = {clean(x[0]) for x in con.execute(existing_query, existing_args).fetchall()}

    with st.status(
        "Submitting your registration..." if role == ROLE_VENDOR else "Processing vendor submission...",
        expanded=role != ROLE_VENDOR,
    ) as status_box:
        if role != ROLE_VENDOR:
            st.write("1/5 · Checking mandatory fields and contact details")
            st.write("2/5 · Validating tax and banking formats")
            st.write("3/5 · Reading uploaded documents and comparing visible identifiers")
        existing_documents = []
        if is_update:
            previous_vendor = con.execute("SELECT documents FROM vendors WHERE id=?", (vendor_id,)).fetchone()
            existing_documents = json.loads(previous_vendor["documents"] or "[]") if previous_vendor else []
        document_findings, docs = compare_documents(data, uploaded_docs, vendor_id, existing_documents)
        if role != ROLE_VENDOR:
            st.write("4/5 · Checking duplicate identifiers and required information")
        status, risk, findings, reason = validate(data, existing, document_findings)
        assigned_role = route_role(status, risk)
        if role != ROLE_VENDOR:
            st.write("5/5 · Generating decision and audit record")
        save_vendor_submission(con, vendor_id, is_update, data, docs, status, risk, findings, reason, assigned_role)
        delete_vendor_draft(con, current_invite["id"])
        st.session_state.pop("loaded_draft_updated_at", None)
        audit(
            con,
            vendor_id,
            vendor_email if role == ROLE_VENDOR else "Vendor portal",
            "Registration updated" if is_update else "Submission processed",
            json.dumps({"status": status, "risk": risk, "assigned_to": assigned_role, "reason": reason}),
        )
        con.execute(
            "UPDATE invitations SET status='Submitted', vendor_id=?, request_note=NULL, request_type=NULL WHERE id=?",
            (vendor_id, current_invite["id"]),
        )
        con.commit()
        if assigned_role != "Automated":
            notify_approver(con, vendor_id, company, status, risk, reason)
        status_box.update(
            label="Registration submitted" if role == ROLE_VENDOR else f"Workflow completed · {status}",
            state="complete",
            expanded=role != ROLE_VENDOR,
        )

    if role == ROLE_VENDOR:
        st.success(f"Your submission was received. Reference: {vendor_id}")
        if status == "Approved":
            st.info("Registration status: Approved. The procurement team will contact you if anything else is needed.")
        elif status == "Pending":
            st.info("Registration status: Under review. The procurement team may email you if it needs an update.")
        else:
            st.info("Registration status: Not approved. Please contact the procurement team for next steps.")
        st.rerun()
    else:
        st.success(f"Submission {vendor_id} processed: {status}")
        st.metric("Risk classification", risk)
        st.write("**Decision reasoning:**", reason)
        if assigned_role != "Automated":
            st.write("**Internal review route:**", assigned_role)
        if docs:
            st.markdown("**Document readability**")
            render_paginated_dataframe(
                pd.DataFrame([
                    {
                        "Document": d["type"], "File": d["filename"],
                        "Read status": d["read_note"], "Identifiers found": json.dumps(d["identifiers"]),
                    }
                    for d in docs
                ]),
                "submission_document_readability",
            )
        if findings:
            st.markdown("**Validation findings**")
            render_paginated_dataframe(
                pd.DataFrame(findings, columns=["Check", "Finding", "Severity"]),
                "submission_validation_findings",
            )
        else:
            st.info("No validation exceptions detected.")


def render_vendor_records(con, role, actor, is_review_queue):
    all_records = load_vendors(con)
    title_col, invite_col = st.columns([5, 1])
    title_col.subheader("Pending vendor reviews" if is_review_queue else "Vendor records")
    if role == ROLE_ADMIN and not is_review_queue and invite_col.button("＋ Invite vendor", use_container_width=True):
        st.session_state.active_menu = "Invite vendor"
        st.rerun()
    st.caption("Search the register, then open a record to review its details, documents, checks, and activity.")
    if all_records.empty:
        st.info("No vendor submissions have been recorded yet.")
        return

    metric_cols = st.columns(4)
    metric_cols[0].metric("📋 All records", len(all_records))
    metric_cols[1].metric("⏳ Pending", int((all_records.status == "Pending").sum()))
    metric_cols[2].metric("✅ Onboarded", int((all_records.status == "Approved").sum()))
    metric_cols[3].metric("❌ Rejected", int((all_records.status == "Rejected").sum()))

    filters = st.columns([2, 1, 1])
    search = filters[0].text_input("Search vendors", placeholder="Company, ID, email, or tax ID")
    status_options = ["Pending"] if is_review_queue else ["All statuses", "Pending", "Approved", "Rejected"]
    selected_status = filters[1].selectbox("Status", status_options, index=0, disabled=is_review_queue)
    selected_risk = filters[2].selectbox("Risk", ["All risks", "Low", "Medium", "High"])

    view = all_records.copy()
    if is_review_queue:
        view = view[view.status == "Pending"]
    elif selected_status != "All statuses":
        view = view[view.status == selected_status]
    if selected_risk != "All risks":
        view = view[view.risk == selected_risk]
    if search.strip():
        mask = pd.Series(False, index=view.index)
        for column in ("company_name", "id", "email", "tax_id"):
            mask |= view[column].fillna("").astype(str).str.contains(search.strip(), case=False, na=False, regex=False)
        view = view[mask]
    view = view.sort_values("created_at", ascending=False)

    if is_review_queue:
        view = view.copy()
        view["pending_age"] = view["created_at"]
        table = view[["id", "created_at", "company_name", "email", "tax_id", "status", "risk", "pending_age"]].rename(columns={
            "id": "Vendor ID", "created_at": "Submitted", "company_name": "Company",
            "email": "Contact email", "tax_id": "Tax ID", "status": "Status", "risk": "Risk", "pending_age": "Age",
        })
    else:
        table = view[["id", "created_at", "company_name", "email", "tax_id", "status", "risk"]].rename(columns={
            "id": "Vendor ID", "created_at": "Submitted", "company_name": "Company",
            "email": "Contact email", "tax_id": "Tax ID", "status": "Status", "risk": "Risk",
        })
    view_ids = view["id"].astype(str).tolist()
    detail_key = f"open_vendor_detail_{'review' if is_review_queue else 'all'}"
    detail_id = st.session_state.get(detail_key)
    if detail_id not in view_ids:
        st.session_state.pop(detail_key, None)
        detail_id = None

    if not view.empty and not detail_id:
        table_key = "review" if is_review_queue else "all"
        page_key = f"vendor_table_page_{table_key}"
        size_key = f"vendor_table_page_size_{table_key}"
        filter_signature = (is_review_queue, search.strip().casefold(), selected_status, selected_risk)
        signature_key = f"vendor_table_filter_{table_key}"
        if st.session_state.get(signature_key) != filter_signature:
            st.session_state[signature_key] = filter_signature
            st.session_state[page_key] = 1
        page_size = int(st.session_state.get(size_key, 5))
        page_count = max(1, (len(table) + page_size - 1) // page_size)
        page = min(max(1, int(st.session_state.get(page_key, 1))), page_count)
        st.session_state[page_key] = page
        start = (page - 1) * page_size
        end = min(start + page_size, len(table))
        selected_vendor = render_vendor_table(table.iloc[start:end], table_key)
        if selected_vendor:
            st.session_state[detail_key] = selected_vendor
            st.rerun()
        st.caption("Select a Vendor ID to open its details.")
        pager_left, pager_info, pager_prev, pager_next = st.columns([1.2, 2.4, 1, 1], vertical_alignment="center")
        page_size_choice = pager_left.selectbox(
            "Rows per page", [5, 10, 25, 50], index=[5, 10, 25, 50].index(page_size), key=size_key
        )
        page_count = max(1, (len(table) + page_size_choice - 1) // page_size_choice)
        pager_info.caption(f"Showing {start + 1}–{end} of {len(table)} records · Page {page} of {page_count}")
        if pager_prev.button("← Previous", key=f"vendor_page_prev_{table_key}", disabled=page <= 1, use_container_width=True):
            st.session_state[page_key] = page - 1
            st.rerun()
        if pager_next.button("Next →", key=f"vendor_page_next_{table_key}", disabled=page >= page_count, use_container_width=True):
            st.session_state[page_key] = page + 1
            st.rerun()

    if view.empty:
        st.info("No records match these filters. Try clearing the search or choosing another status or risk.")
        return
    if not detail_id:
        st.download_button(
            "Export filtered records (CSV)",
            view.drop(columns=["documents", "findings"]).to_csv(index=False).encode("utf-8"),
            "vendor_records.csv",
            "text/csv",
            key=f"export_csv_{'review' if is_review_queue else 'all'}",
        )
        st.info("Select a vendor row above to view the full record.")
        st.stop()

    selected = detail_id
    if st.button("← Back to vendor records", key=f"back_to_records_{'review' if is_review_queue else 'all'}"):
        st.session_state.pop(detail_key, None)
        st.rerun()
    row = con.execute("SELECT * FROM vendors WHERE id=?", (selected,)).fetchone()
    st.divider()
    caption_parts = [f"Vendor ID {row['id']}", f"Submitted {format_timestamp(row['created_at'])}"]
    if "updated_at" in row.keys() and row["updated_at"]:
        caption_parts.append(f"Updated {format_timestamp(row['updated_at'])}")
    title_col, status_col, risk_col = st.columns([4.6, 1.25, 1])
    title_col.markdown(f"### {row['company_name']}")
    title_col.caption(" · ".join(caption_parts))
    with status_col.container(border=True):
        st.caption("STATUS")
        status_markup = render_pill_html(row["status"])
        if row["status"] == "Pending":
            age_label, age_class = format_pending_age(row["created_at"])
            status_markup += (
                f' <span class="vf-pill {age_class}" style="margin-top:0.25rem">'
                f"{html_escape(age_label)}</span>"
            )
        st.markdown(status_markup, unsafe_allow_html=True)
    with risk_col.container(border=True):
        st.caption("RISK")
        st.markdown(render_pill_html(row["risk"]), unsafe_allow_html=True)

    overview_tab, documents_tab, checks_tab, activity_tab, actions_tab = st.tabs(
        ["Overview", "Documents", "Checks", "Activity", "Actions"]
    )
    with overview_tab:
        profile_col, bank_col = st.columns(2)
        with profile_col.container(border=True):
            st.markdown("#### Company and contact")
            info_left, info_right = st.columns(2)
            info_left.caption("CONTACT PERSON")
            info_left.write(row["contact_name"] or "—")
            info_right.caption("EMAIL")
            info_right.write(row["email"] or "—")
            info_left.caption("COUNTRY")
            info_left.write(row["country"] or "—")
            info_right.caption("TAX ID")
            info_right.write(row["tax_id"] or "—")
            st.caption("REGISTERED ADDRESS")
            st.write(row["address"] or "—")
        with bank_col.container(border=True):
            st.markdown("#### Banking details")
            bank_left, bank_right = st.columns(2)
            bank_left.caption("BANK")
            bank_left.write(row["bank_name"] or "—")
            bank_right.caption("ACCOUNT HOLDER")
            bank_right.write(row["account_name"] or "—")
            bank_left.caption("ACCOUNT NUMBER")
            bank_left.write(row["account_number"] or "—")
            bank_right.caption("IFSC")
            bank_right.write(row["ifsc"] or "—")
            st.caption("ASSIGNED REVIEWER")
            st.write(row["reviewer"] or "—")
        with st.container(border=True):
            st.markdown("#### Decision summary")
            st.write(row["decision_reason"] or "No decision summary recorded.")
            decided_by = row["decided_by"] if "decided_by" in row.keys() else None
            decided_at = row["decided_at"] if "decided_at" in row.keys() else None
            if decided_by or decided_at:
                st.caption("DECISION RECORD")
                st.write(f"{decided_by or '—'} · {format_timestamp(decided_at)}" if decided_at else (decided_by or "—"))
            if row["review_note"]:
                st.caption("REVIEWER NOTE")
                st.write(row["review_note"])

    with documents_tab:
        saved_docs = json.loads(row["documents"] or "[]")
        if saved_docs and isinstance(saved_docs[0], dict):
            for doc in saved_docs:
                with st.container(border=True):
                    doc_info, doc_download = st.columns([4, 1])
                    doc_info.markdown(f"**{doc['type']}**")
                    doc_info.caption(f"{doc['filename']} · {doc['read_note']}")
                    stored = resolve_stored_document(doc.get("stored_as"))
                    if stored and stored.is_file():
                        payload = stored.read_bytes()
                        doc_download.download_button(
                            "Download",
                            payload,
                            doc["filename"],
                            key=f"download_{selected}_{doc['stored_as']}",
                            use_container_width=True,
                        )
                        if stored.suffix.lower() in (".png", ".jpg", ".jpeg"):
                            st.image(payload, caption=doc["filename"], width=420)
                    identifiers = doc.get("identifiers", {})
                    if identifiers:
                        st.caption("Extracted values: " + json.dumps(identifiers))
        elif saved_docs:
            st.write(", ".join(str(doc) for doc in saved_docs))
        else:
            st.info("No supporting documents were uploaded.")

    with checks_tab:
        saved_findings = json.loads(row["findings"] or "[]")
        if saved_findings:
            render_paginated_dataframe(
                pd.DataFrame(saved_findings, columns=["Check", "Finding", "Severity"]),
                f"vendor_findings_{selected}",
            )
        else:
            st.success("No validation findings. All configured checks passed.")

    with activity_tab:
        with st.container(border=True):
            st.markdown("#### Internal comments")
            st.caption("Visible only to Admin and Approver accounts. Vendors never see these notes.")
            with st.form(f"add_comment_form_{selected}", clear_on_submit=True):
                new_comment = st.text_area("Add internal note", height=72, placeholder="Share context, verification checks, or follow-up questions...")
                post_comment = st.form_submit_button("Post note", type="primary")
            if post_comment:
                if not new_comment.strip():
                    st.error("Write a note before posting.")
                else:
                    add_vendor_comment(con, selected, actor, new_comment)
                    audit(con, selected, actor, "Internal comment added", new_comment.strip()[:240])
                    st.success("Internal note posted.")
                    st.rerun()
            comments = load_vendor_comments(con, selected)
            if comments:
                for comment in comments:
                    st.markdown(
                        f"**{html_escape(comment['author'])}** · "
                        f"<span style='color:#655d70;font-size:0.86rem'>{html_escape(format_timestamp(comment['created_at']))}</span>",
                        unsafe_allow_html=True,
                    )
                    st.write(comment["body"])
                    st.markdown("<hr style='margin:0.35rem 0; opacity:0.2'>", unsafe_allow_html=True)
            else:
                st.caption("No internal comments yet.")
        st.markdown("#### Audit history")
        history = pd.read_sql_query(
            """SELECT a.timestamp,a.actor,a.action,a.details FROM audit a
               LEFT JOIN invitations i ON a.vendor_id=i.id
               WHERE a.vendor_id=? OR i.vendor_id=?
               ORDER BY a.timestamp DESC, a.id DESC""",
            con,
            params=(selected, selected),
        )
        if history.empty:
            st.info("No activity has been recorded yet.")
        else:
            history_view = format_table_timestamps(
                history.rename(columns={"timestamp": "Time", "actor": "By", "action": "Action", "details": "Details"}),
                ["Time"],
            )
            render_paginated_dataframe(history_view, f"vendor_activity_{selected}")

    with actions_tab:
        if role == ROLE_APPROVER and row["status"] == "Pending":
            with st.container(border=True):
                st.markdown("#### Review decision")
                st.caption("Record a short reason so the decision is clear in the activity history.")
                review_note = st.text_input("Decision note (optional)", key=f"approver_note_{selected}")
                approve_col, reject_col = st.columns(2)
                if approve_col.button("Approve vendor", type="primary", key=f"review_approve_{selected}", use_container_width=True):
                    decided_at = datetime.now().isoformat(timespec="seconds")
                    con.execute(
                        "UPDATE vendors SET status='Approved', review_note=?, decided_by=?, decided_at=? WHERE id=?",
                        (review_note, actor, decided_at, selected),
                    )
                    con.commit()
                    audit(con, selected, actor, "Approved vendor", review_note or "Approved by reviewer.")
                    st.success("Vendor approved and activity recorded.")
                    st.rerun()
                if reject_col.button("Reject vendor", key=f"review_reject_{selected}", use_container_width=True):
                    decided_at = datetime.now().isoformat(timespec="seconds")
                    con.execute(
                        "UPDATE vendors SET status='Rejected', review_note=?, decided_by=?, decided_at=? WHERE id=?",
                        (review_note, actor, decided_at, selected),
                    )
                    con.commit()
                    audit(con, selected, actor, "Rejected vendor", review_note or "Rejected by reviewer.")
                    st.warning("Vendor rejected and activity recorded.")
                    st.rerun()
        if role in (ROLE_ADMIN, ROLE_APPROVER) and row["status"] in ("Pending", "Rejected"):
            with st.container(border=True):
                st.markdown("#### Request an update")
                st.caption("Send the vendor a secure link to correct details or replace documents. The link expires in seven days.")
                request_type = st.selectbox(
                    "What should the vendor update?",
                    ["Registration details", "Supporting documents", "Details and documents"],
                    key=f"request_type_{selected}",
                )
                saved_findings = json.loads(row["findings"] or "[]")
                issue_lines = "\n".join("- " + finding[1] for finding in saved_findings)
                request_text = {
                    "Registration details": "Please review and update the registration details below:",
                    "Supporting documents": "Please re-upload the requested supporting documents:",
                    "Details and documents": "Please update the registration details and re-upload the requested supporting documents:",
                }[request_type]
                default_note = (
                    f"Hello {row['contact_name'] or 'Vendor'},\n\n{request_text}\n"
                    f"{issue_lines or '- Please provide the additional information requested by Procurement.'}\n\n"
                    "Use your VendorFlow link to update the form and documents.\n\nRegards,\nProcurement Team"
                )
                note_key = f"vendor_followup_{selected}"
                type_key = f"last_request_type_{selected}"
                if st.session_state.get(type_key) != request_type:
                    st.session_state[note_key] = default_note
                    st.session_state[type_key] = request_type
                with st.expander("Edit email message", expanded=False):
                    st.text_area("Message to vendor", height=105, key=note_key)
                request_note = st.session_state.get(note_key, default_note)
                if st.button("Send update request", type="primary", key=f"request_update_{selected}", use_container_width=True):
                    if not request_note.strip():
                        st.error("Enter a message before sending the update request.")
                    elif not row["email"]:
                        st.error("This record has no vendor email address.")
                    else:
                        invite = con.execute(
                            "SELECT * FROM invitations WHERE vendor_id=? ORDER BY created_at DESC LIMIT 1",
                            (selected,),
                        ).fetchone()
                        if not invite:
                            st.error("No invitation is linked to this vendor record, so an update link cannot be issued.")
                        else:
                            raw_token = secrets.token_urlsafe(32)
                            expires = (datetime.now() + timedelta(days=7)).isoformat(timespec="seconds")
                            con.execute(
                                """UPDATE invitations
                                   SET token_hash=?, expires_at=?, status='Action requested',
                                       request_note=?, request_type=?
                                   WHERE id=?""",
                                (hash_token(raw_token), expires, request_note.strip(), request_type, invite["id"]),
                            )
                            con.commit()
                            update_url = f"{app_base_url()}/?{urlencode({'invite': raw_token})}"
                            email_body = (
                                f"Update requested: {request_type}\n\n{request_note.strip()}\n\n"
                                f"Open your secure VendorFlow update form:\n{update_url}\n\n"
                                "This link expires in seven days."
                            )
                            sent, email_result = send_email(
                                row["email"], f"VendorFlow: update requested for {row['company_name']}", email_body
                            )
                            audit(
                                con,
                                selected,
                                actor,
                                "Vendor update requested",
                                f"Invitation {invite['id']}; email to {row['email']}; {email_result}",
                            )
                            if sent:
                                st.success("Update request emailed. The vendor link is valid for seven days.")
                            else:
                                st.warning(
                                    "The update link was created, but email delivery did not complete. "
                                    "Copy the link below and send it manually."
                                )
                                st.info(email_result)
                            st.code(update_url)
        elif row["status"] in ("Approved", "Action requested"):
            st.info("No follow-up is needed for this vendor at the moment.")

    st.download_button(
        "Export filtered records (CSV)",
        view.drop(columns=["documents", "findings"]).to_csv(index=False).encode("utf-8"),
        "vendor_records.csv",
        "text/csv",
    )


def render_user_management(con, account):
    st.subheader("Internal user master")
    users = pd.read_sql_query(
        "SELECT id,name,email,role,status,created_at,last_login FROM internal_users ORDER BY created_at DESC",
        con,
    )
    add_col, update_col, _ = st.columns([1, 1.2, 5])
    if add_col.button("＋ Add user", type="primary", use_container_width=True):
        st.session_state.show_add_user = not st.session_state.get("show_add_user", False)
        st.session_state.show_update_user = False
        st.rerun()
    if update_col.button("✎ Update user", use_container_width=True, disabled=users.empty):
        st.session_state.show_update_user = not st.session_state.get("show_update_user", False)
        st.session_state.show_add_user = False
        st.rerun()

    user_notice = st.session_state.pop("user_management_notice", None)
    if user_notice:
        notice_text, notice_url, notice_body = user_notice
        st.success(notice_text) if not notice_url else st.warning(notice_text)
        if notice_url:
            st.markdown("**One-time activation link**")
            st.code(notice_url)
        if notice_body:
            with st.expander("Invitation email preview"):
                st.text(notice_body)

    if st.session_state.get("show_add_user", False):
        with st.container(border=True):
            st.markdown("#### Add an employee")
            with st.form("add_internal_user"):
                add_name = st.text_input("Employee name *", key="add_internal_name")
                add_email = st.text_input("Work email *", key="add_internal_email")
                add_role = st.selectbox("Role", [ROLE_ADMIN, ROLE_APPROVER], key="add_internal_role")
                add_submit_col, add_cancel_col = st.columns(2)
                add_user = add_submit_col.form_submit_button(
                    "Add user and send invitation", type="primary", use_container_width=True
                )
                cancel_add = add_cancel_col.form_submit_button("Cancel", use_container_width=True)
            if cancel_add:
                st.session_state.show_add_user = False
                st.rerun()
            if add_user:
                if not add_name.strip() or not is_valid_email(add_email):
                    st.error("Enter an employee name and valid work email.")
                elif con.execute(
                    "SELECT 1 FROM internal_users WHERE lower(email)=lower(?)", (add_email.strip(),)
                ).fetchone():
                    st.error("A user with this email already exists.")
                else:
                    result = create_staff_invitation(con, add_name, add_email, add_role, format_actor(account))
                    notice = (
                        f"Invitation sent to {add_email.strip()} as {add_role}."
                        if result["sent"]
                        else f"User added, but the invitation email was not sent: {result['note']}"
                    )
                    st.session_state.user_management_notice = (
                        notice, None if result["sent"] else result["url"], result["body"],
                    )
                    st.session_state.show_add_user = False
                    st.rerun()

    if st.session_state.get("show_update_user", False) and not users.empty:
        with st.container(border=True):
            st.markdown("#### Update an employee")
            user_options = {
                f"{user['name']} · {user['email']} · {user['role']}": user["id"]
                for user in users.to_dict("records")
            }
            selected_user_label = st.selectbox("Choose a user", list(user_options), key="update_user_choice")
            selected_user_id = user_options[selected_user_label]
            selected_user = con.execute("SELECT * FROM internal_users WHERE id=?", (selected_user_id,)).fetchone()
            is_self = selected_user_id == account["id"]
            with st.form(f"update_internal_user_{selected_user_id}"):
                update_name = st.text_input("Employee name", value=selected_user["name"], key=f"edit_name_{selected_user_id}")
                st.text_input("Work email", value=selected_user["email"], disabled=True, key=f"edit_email_{selected_user_id}")
                update_role = st.selectbox(
                    "Role", [ROLE_ADMIN, ROLE_APPROVER],
                    index=[ROLE_ADMIN, ROLE_APPROVER].index(selected_user["role"]),
                    disabled=is_self, key=f"edit_role_{selected_user_id}",
                )
                status_choices = [selected_user["status"]] if selected_user["status"] == "Invited" else ["Active", "Inactive"]
                update_status = st.selectbox(
                    "Access status", status_choices, index=status_choices.index(selected_user["status"]),
                    disabled=is_self or selected_user["status"] == "Invited",
                    key=f"edit_status_{selected_user_id}",
                )
                update_save_col, update_cancel_col = st.columns(2)
                save_user = update_save_col.form_submit_button("Save changes", type="primary", use_container_width=True)
                cancel_update = update_cancel_col.form_submit_button("Cancel", use_container_width=True)
            if cancel_update:
                st.session_state.show_update_user = False
                st.rerun()
            if save_user:
                if not update_name.strip():
                    st.error("Employee name cannot be empty.")
                else:
                    con.execute(
                        "UPDATE internal_users SET name=?,role=?,status=? WHERE id=?",
                        (update_name.strip(), update_role, update_status, selected_user_id),
                    )
                    con.commit()
                    audit(
                        con,
                        "USER:" + selected_user_id,
                        format_actor(account),
                        "Internal user updated",
                        f"Name: {update_name.strip()}; Role: {update_role}; Status: {update_status}",
                    )
                    st.session_state.user_management_notice = (
                        f"Updated {update_name.strip()}'s user information.", None, None,
                    )
                    st.session_state.show_update_user = False
                    st.rerun()
            if selected_user["status"] == "Invited" and not is_self:
                if st.button("Resend activation invitation", key=f"resend_internal_invite_{selected_user_id}"):
                    result = resend_staff_invitation(con, selected_user_id, format_actor(account))
                    if result:
                        notice = (
                            f"Activation invitation resent to {selected_user['email']}."
                            if result["sent"]
                            else f"Invitation email was not sent: {result['note']}"
                        )
                        st.session_state.user_management_notice = (
                            notice, None if result["sent"] else result["url"], result["body"],
                        )
                        st.rerun()
            if selected_user["status"] == "Active":
                if st.button("Issue password reset link (24h)", key=f"reset_internal_pw_{selected_user_id}"):
                    result = create_password_reset(con, selected_user_id, format_actor(account))
                    if result:
                        notice = (
                            f"Password reset link emailed to {selected_user['email']}."
                            if result["sent"]
                            else f"Reset link created, but email was not sent: {result['note']}"
                        )
                        st.session_state.user_management_notice = (
                            notice, None if result["sent"] else result["url"], result["body"],
                        )
                        st.rerun()

    st.markdown("#### Users in the system")
    if users.empty:
        st.info("No internal users have been added yet.")
    else:
        user_table = users[["name", "email", "role", "status", "created_at", "last_login"]].rename(columns={
            "name": "Employee", "email": "Email", "role": "Role", "status": "Status",
            "created_at": "Added", "last_login": "Last sign-in",
        }).fillna("—")
        user_table = format_table_timestamps(user_table, ["Added", "Last sign-in"])
        render_paginated_dataframe(user_table, "user_management")


def render_audit_trail(con):
    st.subheader("Audit trail")
    rows = pd.read_sql_query("SELECT * FROM audit ORDER BY timestamp DESC, id DESC", con)
    if rows.empty:
        st.info("No audit events yet.")
        return
    filter_col, action_col = st.columns([2, 1])
    search_term = filter_col.text_input("Filter activity", placeholder="Vendor ID, actor, action, or details")
    action_options = ["All actions"] + sorted(rows["action"].dropna().unique().tolist())
    selected_action = action_col.selectbox("Action", action_options)

    filtered = rows.copy()
    if selected_action != "All actions":
        filtered = filtered[filtered["action"] == selected_action]
    if search_term.strip():
        needle = search_term.strip()
        mask = pd.Series(False, index=filtered.index)
        for col in ("vendor_id", "actor", "action", "details"):
            mask |= filtered[col].fillna("").astype(str).str.contains(needle, case=False, na=False, regex=False)
        filtered = filtered[mask]

    st.caption(f"Showing {len(filtered)} of {len(rows)} audit events.")
    audit_view = format_table_timestamps(
        filtered.rename(columns={"id": "ID", "vendor_id": "Reference", "timestamp": "Time",
                                 "actor": "By", "action": "Action", "details": "Details"}),
        ["Time"],
    )
    render_paginated_dataframe(audit_view, "audit_trail")
    st.download_button(
        "Export audit trail (CSV)",
        filtered.to_csv(index=False).encode("utf-8"),
        "vendor_audit_trail.csv",
        "text/csv",
    )


def render_about():
    st.subheader("Product scope, rules and assumptions")
    st.markdown("""
**What this product does**
- Lets an Admin create staff accounts, assign Admin or Approver roles, send activation invitations, and issue 24-hour password reset links.
- Protects staff and vendor sign-in with SQLite-backed rate limiting / temporary lockout (5 failed attempts in 15 minutes → 5-minute cooldown).
- Lets an Admin invite one vendor or import a workbook (with duplicate detection + skip option), and **resend or revoke** active vendor invitations.
- Captures vendor registration information with **Save draft**, Excel prefill, and OCR document extraction (with field-level confidence hints and expanded document labels).
- Applies deterministic, explainable validation rules including **PAN ↔ GSTIN consistency**, optional strict mod-36 GSTIN check digit (`VENDORFLOW_STRICT_GSTIN_CHECKSUM=1`), and legal-suffix bank-name matching (`Pvt Ltd` ≡ `Private Limited`).
- Lets an Approver track **Pending aging/SLA badges**, approve or reject submissions with recorded `decided_by` / `decided_at` / reviewer notes, post **internal-only comments**, and request vendor updates or document re-uploads.
- Preserves original submission timestamps (`created_at`) while tracking resubmissions (`updated_at`).
- Hides internal vendor records, comments, and review queues from the Vendor workspace.
- Gives Admins and Approvers access to the full register, record history, and filterable audit trail.
- Sends pending-review notifications to active Approver accounts when SMTP is configured.
- Maintains a persistent SQLite vendor register and audit trail.

**Architecture**
- `app.py` — Streamlit entrypoint and page views.
- `vendorflow/db.py` — SQLite schema, idempotent migrations, and audit helpers.
- `vendorflow/auth.py` — PBKDF2 password hashing, SHA-256 invitation tokens, and notifications.
- `vendorflow/validation.py` — Deterministic India format checks, mismatch/duplicate rules, and routing.
- `vendorflow/documents.py` — PDF text extraction, local Tesseract OCR, identifier extraction, and cross-checks.
- `vendorflow/excel_utils.py` — Bulk invitation and registration prefill Excel templates/parsers.
- `vendorflow/ui.py` & `vendorflow/styles.py` — Reusable navigation, tables, KPI cards, and theme styles.

**Risk-based routing**
- Low risk: automated approval.
- Medium risk: submission is Pending for an Approver to review.
- High risk: submission is Rejected by the configured demo rules; an Approver can request corrected information and re-review an updated submission.

**Configured India checks**
- GSTIN format (syntactic format only; not verified against a government registry).
- Optional PAN format and IFSC format.
- Bank account holder name compared with company name.
- Duplicate tax ID detection within this app.
- Mandatory information and three required document categories.

**Important limitations**
- OCR and text matching can make mistakes; extracted values are evidence for review, not proof of authenticity.
- Scanned files require the Tesseract OCR engine to be installed separately. Without it, the app flags the file as unreadable and keeps the submission Pending.
- No live bank, GST, sanctions, or government registry integrations are connected.
- A format check does not prove that a tax ID, bank account, or company is genuine.
- This is a local interview demo. Do not enter real personal, banking, or confidential vendor data.
""")
    st.info(
        "The case guide allows any independent stack and asks for a runnable process, visible execution, "
        "dashboard, and 2–4 meaningful edge cases. This implementation is a demonstrable starting product, "
        "not a production compliance system."
    )


def main():
    con = db()
    bootstrap_admin(con)
    st.markdown(GLOBAL_CSS, unsafe_allow_html=True)

    staff_token = st.query_params.get("staff_invite", "")
    if staff_token:
        render_staff_activation(con, staff_token)

    reset_token = st.query_params.get("reset_password", "")
    if reset_token:
        render_password_reset(con, reset_token)

    invite_token = st.query_params.get("invite", "")
    current_invite = find_invitation(con, invite_token)
    vendor_portal_requested = st.query_params.get("vendor", "") == "1"
    vendor_account_id = st.session_state.get("vendor_account_id")
    vendor_account = (
        con.execute("SELECT * FROM vendor_accounts WHERE id=?", (vendor_account_id,)).fetchone()
        if vendor_account_id
        else None
    )
    if vendor_account and not current_invite:
        current_invite = con.execute(
            "SELECT * FROM invitations WHERE id=? AND status IN ('Invited','Submitted','Action requested')",
            (vendor_account["invitation_id"],),
        ).fetchone()
    if vendor_portal_requested and not current_invite and not st.session_state.get("internal_user_id"):
        render_public_vendor_auth(con)
    if invite_token and not current_invite:
        st.markdown(BRAND_MARKUP, unsafe_allow_html=True)
        st.error("This invitation link is invalid or expired. Contact the procurement team for a new invitation.")
        st.stop()
    if current_invite:
        vendor_nav_name = vendor_account["name"] if vendor_account else current_invite["contact_name"]
        render_vendor_navigation(vendor_nav_name, current_invite["contact_email"], bool(vendor_account))
    if current_invite and current_invite["status"] == "Submitted":
        render_submitted_vendor_status(con, current_invite)

    if current_invite:
        render_vendor_registration_form(con, current_invite, ROLE_VENDOR, current_invite["contact_email"])
        return

    user_id = st.session_state.get("internal_user_id")
    account = (
        con.execute("SELECT id,name,email,role,status FROM internal_users WHERE id=?", (user_id,)).fetchone()
        if user_id
        else None
    )
    if not account or account["status"] != "Active":
        st.session_state.pop("internal_user_id", None)
        render_internal_login(con)

    role = account["role"]
    actor = format_actor(account)
    menu = render_internal_navigation(role, account, con)

    if menu == "Invite vendor":
        render_invite_vendor(con, actor)
    elif menu == "Overview":
        render_overview(con)
    elif menu in ("Vendor records", "Review queue"):
        render_vendor_records(con, role, actor, menu == "Review queue")
    elif menu == "User management":
        render_user_management(con, account)
    elif menu == "Audit trail":
        render_audit_trail(con)
    else:
        render_about()


if __name__ == "__main__":
    main()
