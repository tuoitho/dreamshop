package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"ecommerce.local/notification-service/internal/domain"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const pgInvalidTextRepresentation = "22P02"

type Store struct {
	pool *pgxpool.Pool
}

func New(pool *pgxpool.Pool) *Store {
	return &Store{pool: pool}
}

type RecordEventOutcome struct {
	Duplicate            bool
	CustomerNotification *domain.Notification
	AdminNotification    *domain.Notification
}

// RecordEventNotifications idempotently marks event_id as processed and persists
// the rendered customer and/or admin notifications in a single transaction.
func (s *Store) RecordEventNotifications(
	ctx context.Context,
	eventID, eventType string,
	customer, admin *domain.Notification,
) (*RecordEventOutcome, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("begin record event tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	tag, err := tx.Exec(ctx, `
		INSERT INTO processed_events (event_id, event_type, processed_at)
		VALUES ($1, $2, now())
		ON CONFLICT (event_id) DO NOTHING
	`, eventID, eventType)
	if err != nil {
		return nil, fmt.Errorf("insert processed event %q: %w", eventID, err)
	}
	if tag.RowsAffected() == 0 {
		return &RecordEventOutcome{Duplicate: true}, nil
	}

	outcome := &RecordEventOutcome{}
	if customer != nil {
		saved, err := insertNotificationTx(ctx, tx, customer)
		if err != nil {
			return nil, err
		}
		outcome.CustomerNotification = saved
	}
	if admin != nil {
		saved, err := insertNotificationTx(ctx, tx, admin)
		if err != nil {
			return nil, err
		}
		outcome.AdminNotification = saved
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit record event tx: %w", err)
	}
	return outcome, nil
}

func insertNotificationTx(ctx context.Context, tx pgx.Tx, n *domain.Notification) (*domain.Notification, error) {
	id, err := domain.NewUUIDv4()
	if err != nil {
		return nil, err
	}
	var createdAt time.Time
	err = tx.QueryRow(ctx, `
		INSERT INTO notifications (
			id, audience, user_id, event_id, event_type, severity,
			title, body, action_url, reference_type, reference_id, created_at
		) VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())
		ON CONFLICT (event_id, audience) DO NOTHING
		RETURNING created_at
	`,
		id, n.Audience, n.UserID, n.EventID, n.EventType, n.Severity,
		n.Title, n.Body, n.ActionURL, n.ReferenceType, n.ReferenceID,
	).Scan(&createdAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("insert %s notification: %w", n.Audience, err)
	}
	copyNotif := *n
	copyNotif.ID = id
	copyNotif.CreatedAt = createdAt
	copyNotif.Read = false
	return &copyNotif, nil
}

func (s *Store) RecordEmailDelivery(ctx context.Context, eventID, recipientEmail, subject, status, lastError string) error {
	id, err := domain.NewUUIDv4()
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO email_deliveries (id, event_id, recipient_email, subject, status, last_error, created_at)
		VALUES ($1::uuid, $2, $3, $4, $5, $6, now())
	`, id, eventID, recipientEmail, subject, status, lastError)
	if err != nil {
		return fmt.Errorf("insert email delivery log: %w", err)
	}
	return nil
}

func (s *Store) ListCustomerNotifications(ctx context.Context, filter domain.ListFilter) (*domain.ListResult, error) {
	filter = filter.Normalize()

	unreadCount, err := s.GetCustomerUnreadCount(ctx, filter.UserID)
	if err != nil {
		return nil, err
	}

	clauses := []string{"audience = 'CUSTOMER'", "user_id = $1"}
	args := []any{filter.UserID}
	next := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}
	if filter.UnreadOnly {
		clauses = append(clauses, "read_at IS NULL")
	}
	if filter.AfterCreatedAt != nil {
		clauses = append(clauses, "created_at > "+next(filter.AfterCreatedAt.UTC()))
	}
	where := strings.Join(clauses, " AND ")

	var totalItems int64
	if err := s.pool.QueryRow(ctx, "SELECT COUNT(*) FROM notifications WHERE "+where, args...).Scan(&totalItems); err != nil {
		return nil, fmt.Errorf("count customer notifications: %w", err)
	}

	args = append(args, filter.PageSize, (filter.Page-1)*filter.PageSize)
	limitIdx := fmt.Sprintf("$%d", len(args)-1)
	offsetIdx := fmt.Sprintf("$%d", len(args))

	rows, err := s.pool.Query(ctx, `
		SELECT id::text, audience, user_id, event_id, event_type, severity,
		       title, body, action_url, reference_type, reference_id, read_at, created_at
		FROM notifications
		WHERE `+where+`
		ORDER BY created_at DESC, id DESC
		LIMIT `+limitIdx+` OFFSET `+offsetIdx, args...)
	if err != nil {
		return nil, fmt.Errorf("list customer notifications: %w", err)
	}
	defer rows.Close()

	items, err := scanNotifications(rows)
	if err != nil {
		return nil, err
	}
	return &domain.ListResult{
		Items:       items,
		Page:        filter.Page,
		PageSize:    filter.PageSize,
		TotalItems:  totalItems,
		TotalPages:  calcTotalPages(totalItems, filter.PageSize),
		UnreadCount: unreadCount,
	}, nil
}

func (s *Store) GetCustomerUnreadCount(ctx context.Context, userID string) (int64, error) {
	var count int64
	if err := s.pool.QueryRow(ctx, `
		SELECT COUNT(*)
		FROM notifications
		WHERE audience = 'CUSTOMER' AND user_id = $1 AND read_at IS NULL
	`, userID).Scan(&count); err != nil {
		return 0, fmt.Errorf("count unread customer notifications: %w", err)
	}
	return count, nil
}

func (s *Store) MarkCustomerNotificationRead(ctx context.Context, userID, notificationID string) (*domain.Notification, int64, error) {
	n := &domain.Notification{}
	err := s.pool.QueryRow(ctx, `
		UPDATE notifications
		SET read_at = COALESCE(read_at, now())
		WHERE id = $1::uuid AND audience = 'CUSTOMER' AND user_id = $2
		RETURNING id::text, audience, user_id, event_id, event_type, severity,
		          title, body, action_url, reference_type, reference_id, read_at, created_at
	`, notificationID, userID).Scan(
		&n.ID, &n.Audience, &n.UserID, &n.EventID, &n.EventType, &n.Severity,
		&n.Title, &n.Body, &n.ActionURL, &n.ReferenceType, &n.ReferenceID, &n.ReadAt, &n.CreatedAt,
	)
	if err != nil {
		if isNotFoundOrBadUUID(err) {
			return nil, 0, domain.ErrNotificationNotFound
		}
		return nil, 0, fmt.Errorf("mark customer notification read: %w", err)
	}
	n.Read = n.ReadAt != nil
	unread, err := s.GetCustomerUnreadCount(ctx, userID)
	if err != nil {
		return nil, 0, err
	}
	return n, unread, nil
}

func (s *Store) MarkAllCustomerNotificationsRead(ctx context.Context, userID string) (int64, int64, error) {
	tag, err := s.pool.Exec(ctx, `
		UPDATE notifications
		SET read_at = now()
		WHERE audience = 'CUSTOMER' AND user_id = $1 AND read_at IS NULL
	`, userID)
	if err != nil {
		return 0, 0, fmt.Errorf("mark all customer notifications read: %w", err)
	}
	return tag.RowsAffected(), 0, nil
}

func (s *Store) ListAdminNotifications(ctx context.Context, filter domain.ListFilter) (*domain.ListResult, error) {
	filter = filter.Normalize()

	unreadCount, err := s.GetAdminUnreadCount(ctx, filter.UserID)
	if err != nil {
		return nil, err
	}

	args := []any{filter.UserID}
	clauses := []string{"n.audience = 'ADMIN'"}
	next := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}
	if filter.UnreadOnly {
		clauses = append(clauses, "r.read_at IS NULL")
	}
	if sev := strings.ToUpper(strings.TrimSpace(filter.Severity)); sev != "" {
		clauses = append(clauses, "n.severity = "+next(sev))
	}
	if filter.AfterCreatedAt != nil {
		clauses = append(clauses, "n.created_at > "+next(filter.AfterCreatedAt.UTC()))
	}
	where := strings.Join(clauses, " AND ")

	var totalItems int64
	if err := s.pool.QueryRow(ctx, `
		SELECT COUNT(*)
		FROM notifications n
		LEFT JOIN admin_notification_reads r
		  ON r.notification_id = n.id AND r.admin_user_id = $1
		WHERE `+where, args...).Scan(&totalItems); err != nil {
		return nil, fmt.Errorf("count admin notifications: %w", err)
	}

	args = append(args, filter.PageSize, (filter.Page-1)*filter.PageSize)
	limitIdx := fmt.Sprintf("$%d", len(args)-1)
	offsetIdx := fmt.Sprintf("$%d", len(args))

	rows, err := s.pool.Query(ctx, `
		SELECT n.id::text, n.audience, n.user_id, n.event_id, n.event_type, n.severity,
		       n.title, n.body, n.action_url, n.reference_type, n.reference_id,
		       r.read_at, n.created_at
		FROM notifications n
		LEFT JOIN admin_notification_reads r
		  ON r.notification_id = n.id AND r.admin_user_id = $1
		WHERE `+where+`
		ORDER BY n.created_at DESC, n.id DESC
		LIMIT `+limitIdx+` OFFSET `+offsetIdx, args...)
	if err != nil {
		return nil, fmt.Errorf("list admin notifications: %w", err)
	}
	defer rows.Close()

	items, err := scanNotifications(rows)
	if err != nil {
		return nil, err
	}
	return &domain.ListResult{
		Items:       items,
		Page:        filter.Page,
		PageSize:    filter.PageSize,
		TotalItems:  totalItems,
		TotalPages:  calcTotalPages(totalItems, filter.PageSize),
		UnreadCount: unreadCount,
	}, nil
}

func (s *Store) GetAdminUnreadCount(ctx context.Context, adminUserID string) (int64, error) {
	var count int64
	if err := s.pool.QueryRow(ctx, `
		SELECT COUNT(*)
		FROM notifications n
		LEFT JOIN admin_notification_reads r
		  ON r.notification_id = n.id AND r.admin_user_id = $1
		WHERE n.audience = 'ADMIN' AND r.read_at IS NULL
	`, adminUserID).Scan(&count); err != nil {
		return 0, fmt.Errorf("count unread admin notifications: %w", err)
	}
	return count, nil
}

func (s *Store) MarkAdminNotificationRead(ctx context.Context, adminUserID, notificationID string) (*domain.Notification, int64, error) {
	n := &domain.Notification{}
	err := s.pool.QueryRow(ctx, `
		SELECT id::text, audience, user_id, event_id, event_type, severity,
		       title, body, action_url, reference_type, reference_id, created_at
		FROM notifications
		WHERE id = $1::uuid AND audience = 'ADMIN'
	`, notificationID).Scan(
		&n.ID, &n.Audience, &n.UserID, &n.EventID, &n.EventType, &n.Severity,
		&n.Title, &n.Body, &n.ActionURL, &n.ReferenceType, &n.ReferenceID, &n.CreatedAt,
	)
	if err != nil {
		if isNotFoundOrBadUUID(err) {
			return nil, 0, domain.ErrNotificationNotFound
		}
		return nil, 0, fmt.Errorf("lookup admin notification: %w", err)
	}

	var readAt time.Time
	if err := s.pool.QueryRow(ctx, `
		INSERT INTO admin_notification_reads (notification_id, admin_user_id, read_at)
		VALUES ($1::uuid, $2, now())
		ON CONFLICT (notification_id, admin_user_id) DO UPDATE
		SET read_at = admin_notification_reads.read_at
		RETURNING read_at
	`, notificationID, adminUserID).Scan(&readAt); err != nil {
		return nil, 0, fmt.Errorf("upsert admin notification read: %w", err)
	}
	n.Read = true
	n.ReadAt = &readAt

	unread, err := s.GetAdminUnreadCount(ctx, adminUserID)
	if err != nil {
		return nil, 0, err
	}
	return n, unread, nil
}

func (s *Store) MarkAllAdminNotificationsRead(ctx context.Context, adminUserID string) (int64, int64, error) {
	tag, err := s.pool.Exec(ctx, `
		INSERT INTO admin_notification_reads (notification_id, admin_user_id, read_at)
		SELECT n.id, $1, now()
		FROM notifications n
		LEFT JOIN admin_notification_reads r
		  ON r.notification_id = n.id AND r.admin_user_id = $1
		WHERE n.audience = 'ADMIN' AND r.notification_id IS NULL
		ON CONFLICT (notification_id, admin_user_id) DO NOTHING
	`, adminUserID)
	if err != nil {
		return 0, 0, fmt.Errorf("mark all admin notifications read: %w", err)
	}
	return tag.RowsAffected(), 0, nil
}

func scanNotifications(rows pgx.Rows) ([]*domain.Notification, error) {
	var items []*domain.Notification
	for rows.Next() {
		n := &domain.Notification{}
		if err := rows.Scan(
			&n.ID, &n.Audience, &n.UserID, &n.EventID, &n.EventType, &n.Severity,
			&n.Title, &n.Body, &n.ActionURL, &n.ReferenceType, &n.ReferenceID, &n.ReadAt, &n.CreatedAt,
		); err != nil {
			return nil, fmt.Errorf("scan notification: %w", err)
		}
		n.Read = n.ReadAt != nil
		items = append(items, n)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return items, nil
}

func calcTotalPages(total int64, pageSize int32) int32 {
	if total <= 0 || pageSize <= 0 {
		return 0
	}
	return int32((total + int64(pageSize) - 1) / int64(pageSize))
}

func isNotFoundOrBadUUID(err error) bool {
	if errors.Is(err, pgx.ErrNoRows) {
		return true
	}
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == pgInvalidTextRepresentation
}
