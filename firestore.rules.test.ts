/**
 * Security Rules Verification Suite (Dirty Dozen Adversarial Cases)
 * Refer to security_spec.md and firestore.rules.
 * Run against Firebase Emulator Suite with @firebase/rules-unit-testing.
 */
export interface AdversarialTestCase {
  id: number;
  name: string;
  actor: { uid: string; email: string; email_verified: boolean };
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_SECURITY_CASES: AdversarialTestCase[] = [
  {
    id: 1,
    name: 'Self-Admin Escalation on Create',
    actor: { uid: 'client_1', email: 'cliente@exemplo.pt', email_verified: false },
    operation: 'create',
    path: '/users/client_1',
    payload: { uid: 'client_1', email: 'cliente@exemplo.pt', displayName: 'Atacante', role: 'admin', status: 'approved' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Pending Client Self-Approval on Update',
    actor: { uid: 'client_1', email: 'cliente@exemplo.pt', email_verified: false },
    operation: 'update',
    path: '/users/client_1',
    payload: { status: 'approved' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Shadow Field Injection on Profile Create',
    actor: { uid: 'client_1', email: 'cliente@exemplo.pt', email_verified: false },
    operation: 'create',
    path: '/users/client_1',
    payload: { uid: 'client_1', email: 'cliente@exemplo.pt', displayName: 'Teste', role: 'client', status: 'pending', isVip: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Unverified Admin Email Spoofing',
    actor: { uid: 'spoof_uid', email: 'nuno.revez@gmail.com', email_verified: false },
    operation: 'list',
    path: '/users',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Cross-User PII Read',
    actor: { uid: 'client_2', email: 'outro@exemplo.pt', email_verified: true },
    operation: 'get',
    path: '/users/client_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Cross-User Private cTrader Config Read',
    actor: { uid: 'client_2', email: 'outro@exemplo.pt', email_verified: true },
    operation: 'get',
    path: '/users/admin_uid/private/config',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Unapproved Client Private Config Write',
    actor: { uid: 'pending_client', email: 'pendente@exemplo.pt', email_verified: false },
    operation: 'create',
    path: '/users/pending_client/private/config',
    payload: { ownerId: 'pending_client', mode: 'simulator' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Suspended Client Trade Write',
    actor: { uid: 'suspended_client', email: 'suspenso@exemplo.pt', email_verified: true },
    operation: 'create',
    path: '/users/suspended_client/trades/trade_1',
    payload: { ownerId: 'suspended_client', symbol: 'EURUSD', direction: 'BUY' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'OwnerId Spoofing on Trade Entry',
    actor: { uid: 'approved_client', email: 'ok@exemplo.pt', email_verified: true },
    operation: 'create',
    path: '/users/approved_client/trades/trade_2',
    payload: { ownerId: 'other_uid', symbol: 'EURUSD', direction: 'BUY' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Document ID Poisoning (>128 chars)',
    actor: { uid: 'approved_client', email: 'ok@exemplo.pt', email_verified: true },
    operation: 'create',
    path: `/users/approved_client/trades/${'a'.repeat(160)}`,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Value Poisoning (Oversized Token String)',
    actor: { uid: 'approved_client', email: 'ok@exemplo.pt', email_verified: true },
    operation: 'update',
    path: '/users/approved_client/private/config',
    payload: { ctraderAccessToken: 'x'.repeat(2500) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Client-Forged Timestamp on Create',
    actor: { uid: 'client_3', email: 'novo@exemplo.pt', email_verified: false },
    operation: 'create',
    path: '/users/client_3',
    payload: { uid: 'client_3', email: 'novo@exemplo.pt', displayName: 'Novo', role: 'client', status: 'pending', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
];
