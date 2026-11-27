CREATE TABLE processed_events (
    event_id text PRIMARY KEY,
    event_type text NOT NULL DEFAULT '',
    processed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notifications (
    id uuid PRIMARY KEY,
    audience text NOT NULL CHECK (audience IN ('CUSTOMER', 'ADMIN')),
    user_id text NOT NULL DEFAULT '',
    event_id text NOT NULL,
    event_type text NOT NULL,
    severity text NOT NULL DEFAULT 'INFO' CHECK (severity IN ('INFO', 'SUCCESS', 'WARNING', 'CRITICAL')),
    title text NOT NULL,
    body text NOT NULL,
    action_url text NOT NULL DEFAULT '',
    reference_type text NOT NULL DEFAULT '',
    reference_id text NOT NULL DEFAULT '',
    read_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (event_id, audience)
);

CREATE INDEX notifications_customer_inbox_idx
    ON notifications (user_id, created_at DESC, id DESC)
    WHERE audience = 'CUSTOMER';

CREATE INDEX notifications_customer_unread_idx
    ON notifications (user_id)
    WHERE audience = 'CUSTOMER' AND read_at IS NULL;

CREATE INDEX notifications_admin_feed_idx
    ON notifications (created_at DESC, id DESC)
    WHERE audience = 'ADMIN';

CREATE TABLE admin_notification_reads (
    notification_id uuid NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
    admin_user_id text NOT NULL,
    read_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (notification_id, admin_user_id)
);

CREATE INDEX admin_notification_reads_admin_idx
    ON admin_notification_reads (admin_user_id, notification_id);

CREATE TABLE email_deliveries (
    id uuid PRIMARY KEY,
    event_id text NOT NULL,
    recipient_email text NOT NULL,
    subject text NOT NULL,
    status text NOT NULL CHECK (status IN ('SENT', 'FAILED', 'SKIPPED')),
    last_error text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX email_deliveries_event_idx
    ON email_deliveries (event_id);
