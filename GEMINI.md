# MoneyFlow Workspace Rules

These rules apply automatically to every conversation and agent working inside the `moneyFlow` repository.

## 1. Automatic Verification, Commit & GitHub Push
- Whenever you complete code or configuration changes requested by the user:
  1. Run `node -c` on any modified `backend/` JavaScript files.
  2. If any files under `frontend/` were modified, run `npm run build --prefix frontend` and verify the production build passes with 0 errors.
  3. Automatically stage, commit with a clear conventional commit message, and push to `origin/main`:
     `git add -A && git commit -m "<type>(<scope>): <summary>" && git push origin main`
- Never commit `.env` or `backend/.env` or any credentials.
- Do not commit or push when the user only asks a question (no code edits requested) or explicitly asks not to push.

## 2. Backend & MongoDB Schema Conventions
- **`users` collection** (`backend/models/Member.js`, `backend/models/User.js`): Unified collection for registered users and contact members.
- **`for-self` collection** (`backend/models/ForSelf.js`): Store `entryCreator` (keep virtual aliases only for backward compatibility).
- **`to-pay` collection** (`backend/models/ToPay.js`): Store `entryCreator`, `payer`, and `toPay`. Do **not** store `fromName` or `forName` fields in MongoDB documents.
- **`to-receive` collection** (`backend/models/Entry.js`): Store `entryCreator`, `receiver`, and `fromReceive`. Do **not** store `fromName` or `forName` fields in MongoDB documents.
- **Sorting**: Order entries strictly latest-to-oldest by `date` and `time` with deterministic `createdAt` tie-breakers (`compareEntriesLatestFirst` in `backend/utils/formatters.js`).
- **Auto-Settlement**: Auto-settled groups share a `settlementGroupId` (`backend/utils/settlementHelper.js`). Editing or deleting an auto-settled entry must only recalculate/unsettle that specific `settlementGroupId` group, leaving past groups untouched.
- **Users vs. Members Management**:
  - On the Users page (`PUT /api/users/:id`, `frontend/src/pages/UsersPage.jsx`), **Joined** users (`hasLoggedIn || joinDate`) have Edit disabled (with `cursor: not-allowed` and tooltip) and updates blocked (`403`).
  - On the Members page (`PUT /api/members/:id`, `frontend/src/modals/EditMemberModal.jsx`), email is optional for unjoined members; if an unjoined placeholder member's email is edited to match an already-joined MoneyFlow account, merge/link all transactions and notifications via `mergePlaceholderIntoJoinedMember` (`backend/controllers/memberController.js`).

## 3. Frontend & PWA Conventions
- **PWA Install Visibility** (`frontend/src/utils/pwa.js`, `frontend/src/main.jsx`, `frontend/src/App.jsx`):
  - Capture `beforeinstallprompt` globally at startup (`initPwaInstallListener`).
  - Keep the Download App button/icon visible whenever accessed via browser URL (do not treat `android-app://` referrers or `minimal-ui` as standalone) and hide it only when running in installed standalone app modes.
- **Toast Notifications** (`frontend/src/components/AppToast.jsx`):
  - Keep toasts bottom-left; when the mobile/tablet bottom navigation bar is visible (`< lg`), position toasts above the bottom bar and display compact messages (check icon + `"Success"` for success; cross icon + condensed short error message for errors).
