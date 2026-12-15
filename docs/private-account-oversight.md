# Private account oversight deployment

Migration `202612150180_private_account_oversight.sql` starts new, immutable account activity history. It deliberately leaves the designated account unset. No owner, head, staff member, browser RPC or service-role client can claim the feature or read its tables. Apply the migration using the project's privileged database deployment process before releasing the interface.

Verify the requesting user's current Auth UUID against the actual account through the privileged deployment process. Do not infer it from a name, an old email roster, another owner or the first account found. Set the psql variable `verified_owner_uuid` to that verified UUID and run the following through a privileged database connection:

```sql
begin;
update public.account_oversight_config c
set designated_user_id=s.user_id
from public.staff s
where c.singleton and c.designated_user_id is null
 and s.user_id=:'verified_owner_uuid'::uuid and s.active and s.role='owner'
returning c.designated_user_id,c.tracking_started_at;
-- Commit only if exactly the verified UUID was returned; otherwise roll back.
commit;
```

This binds one existing active owner without granting or changing any role. Verify `is_account_oversight_owner()` with that person's own completed password/MFA session, and verify a different owner receives `false` and cannot call either data RPC. A database administrator can revoke access by setting `designated_user_id=null`; do not delete the audit. Account recovery or reassignment requires the same privileged identity-verification process. There is no browser enrollment or recovery action.

Authorization always requires both the configured UUID and the existing `is_owner()` password, recent MFA, active-membership and owner-role checks. Losing either active status or owner role immediately removes access. Other owners cannot reset this account's password or authenticator through the existing staff endpoints, or alter/delete its protected membership. The account's own existing membership rules, including the last-owner check, still apply. Privileged database recovery is retained.

The two read RPCs are `account_oversight_staff()` and `account_oversight_events(p_user_id uuid default null,p_before_id bigint default null,p_limit integer default 50)`. Staff snapshots contain at most 1,000 people; exceeding that limit returns an explicit error. Events use descending-ID keyset pagination with a maximum of 100 per page. Staff snapshots include existing Auth last-sign-in values; historical activity is not backfilled. Only synthetic `@staff.anudha.com` login local parts are returned as employee IDs, never email addresses or arbitrary user metadata.

Activity captures authoritative changes to Auth last-sign-in timestamps and password hashes, staff creation and role/access/active/department fields, and accounting-membership activation/deactivation. Passwords, hashes, reset nonces, email addresses, IP addresses and raw metadata are never copied into history. `password_reset` means the existing administrator reset flow changed the private reset nonce and retained the password-change requirement; another hash replacement is `password_changed`. A sign-in event records Auth's timestamp change, which can occur before the application's required MFA step completes. It is not evidence that business data was accessed. Failed sign-ins, unchanged-hash requests and unrelated metadata edits are not events.

Auth service writes commonly have no caller UUID. Password events therefore retain a null actor rather than inventing the administrator's identity; staff permission writes retain their authenticated actor when present. This new private history does not replace or import the application's existing operational staff-account log. Audit insertion is transactional: a database audit failure rolls back the underlying change and must be investigated. Database administrators remain trusted and can change database code or privileges; the private boundary protects application accounts, not against database administrators.

Local validation:

```sh
PGLITE_MODULE=/absolute/path/to/@electric-sql/pglite/dist/index.js node tests/private-account-oversight-database.mjs
```

The disposable fixture loads the real owner/MFA/password guard functions and password trigger. It covers unauthorized roles, unconfigured access, table/sequence/function privileges, takeover protection, role/active/password/MFA revocation, safe trigger contents, reset classification, unchanged-password behavior, immutable history, bounded reads, pagination and audit-failure rollback. It does not exercise live Auth transport or concurrent PostgreSQL sessions. The new runtime code is SQL, which CodeQL does not support; database privilege review and behavioral tests are required alongside any JavaScript scan of the interface.
