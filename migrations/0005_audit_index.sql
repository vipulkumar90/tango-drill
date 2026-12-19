-- P9 review F1: the once-a-day progress.write/stats.write checks and the change-pin count scanned the whole append-only audit table.
CREATE INDEX audit_actor_action_at ON audit (actor_id, action, at);
