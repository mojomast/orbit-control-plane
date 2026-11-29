export const COLUMNS = ['todo', 'doing', 'review', 'blocked', 'done'];

const FROM_ORBIT = {
  todo: 'todo',
  submitted: 'todo',
  queued: 'todo',
  doing: 'doing',
  working: 'doing',
  'in-progress': 'doing',
  in_progress: 'doing',
  review: 'review',
  blocked: 'blocked',
  'input-required': 'blocked',
  failed: 'blocked',
  canceled: 'blocked',
  cancelled: 'blocked',
  rejected: 'blocked',
  done: 'done',
  completed: 'done',
  accepted: 'done',
};

export function toColumn(status) {
  const key = String(status || '').trim().toLowerCase();
  return FROM_ORBIT[key] || null;
}

export const ATTEMPT_STATES = [
  'queued',
  'launcher_queued',
  'dispatching',
  'starting',
  'running',
  'backoff',
  'disconnected',
  'cancel_requested',
  'outcome_unknown',
  'not_started',
  'succeeded',
  'failed',
  'cancelled',
  'superseded',
  'accepted',
  'rejected',
];

export const SERVED_ATTEMPT_STATES = [
  'queued', 'provisioning', 'running', 'backoff', 'succeeded', 'failed', 'cancelled', 'unknown',
];

export const ATTEMPT_STATE_TABLE = [
  { lifecycle: 'queued', state: 'queued' },
  { lifecycle: 'launcher_queued', state: 'queued' },
  { lifecycle: 'dispatching', state: 'provisioning' },
  { lifecycle: 'starting', state: 'provisioning' },
  { lifecycle: 'running', state: 'running' },
  { lifecycle: 'backoff', state: 'backoff' },
  { lifecycle: 'disconnected', state: 'backoff' },
  { lifecycle: 'cancel_requested', state: 'running' },
  { lifecycle: 'outcome_unknown', state: 'unknown' },
  { lifecycle: 'not_started', state: 'failed' },
  { lifecycle: 'succeeded', state: 'succeeded' },
  { lifecycle: 'failed', state: 'failed' },
  { lifecycle: 'cancelled', state: 'cancelled' },
  { lifecycle: 'superseded', state: 'cancelled' },
  { lifecycle: 'accepted', state: 'succeeded' },
  { lifecycle: 'rejected', state: 'succeeded' },
  { lifecycle: 'provisioning', state: 'provisioning' },
];

const LIFECYCLE_STATES = new Set(ATTEMPT_STATES);
const SERVED_BY_LIFECYCLE = new Map(ATTEMPT_STATE_TABLE.map(row => [row.lifecycle, row.state]));

export function mapAttemptState(value) {
  const remoteState = value == null ? '' : String(value);
  return {
    state: SERVED_BY_LIFECYCLE.get(remoteState) || 'unknown',
    remote_state: remoteState,
    client_state: LIFECYCLE_STATES.has(remoteState) ? remoteState : null,
  };
}

export const map_attempt_state = mapAttemptState;

export const TERMINAL_ATTEMPTS = new Set([
  'succeeded', 'failed', 'cancelled', 'superseded', 'not_started', 'accepted', 'rejected',
]);

export function isTerminalAttempt(state) {
  return TERMINAL_ATTEMPTS.has(state);
}
