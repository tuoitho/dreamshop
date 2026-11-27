package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	notificationv1 "ecommerce.local/contracts/go/notification/v1"
	"ecommerce.local/notification-service/internal/config"
	"ecommerce.local/notification-service/internal/email"
	"ecommerce.local/notification-service/internal/events"
	notifgrpc "ecommerce.local/notification-service/internal/grpc"
	internalhttp "ecommerce.local/notification-service/internal/http"
	"ecommerce.local/notification-service/internal/identity"
	"ecommerce.local/notification-service/internal/realtime"
	"ecommerce.local/notification-service/internal/store"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
	"google.golang.org/grpc"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("failed to load config: %v", err)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("failed to parse DATABASE_URL: %v", err)
	}
	defer pool.Close()

	if err := pool.Ping(ctx); err != nil {
		log.Fatalf("failed to connect to PostgreSQL: %v", err)
	}
	if err := store.Migrate(ctx, pool); err != nil {
		log.Fatalf("failed to run migrations: %v", err)
	}

	repo := store.New(pool)

	identityClient, err := identity.NewClient(cfg.IdentityGRPCAddr, cfg.IdentityGRPCTimeout)
	if err != nil {
		log.Fatalf("failed to create identity client: %v", err)
	}
	defer func() { _ = identityClient.Close() }()

	var rdb *redis.Client
	if cfg.RedisAddr != "" {
		rdb = redis.NewClient(&redis.Options{
			Addr:     cfg.RedisAddr,
			Password: cfg.RedisPassword,
		})
		pingCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
		if err := rdb.Ping(pingCtx).Err(); err != nil {
			log.Printf("warning: redis ping failed at %s (falling back to in-memory tickets/hub until redis recovers): %v", cfg.RedisAddr, err)
		}
		cancel()
		defer func() { _ = rdb.Close() }()
	}

	hub := realtime.NewHub(cfg.WSTicketTTL, rdb)
	if rdb != nil {
		go hub.RunRedisFanout(ctx)
	}

	emailSender := email.NewSMTPSender(email.SMTPConfig{
		Host:     cfg.SMTPHost,
		Port:     cfg.SMTPPort,
		Username: cfg.SMTPUsername,
		Password: cfg.SMTPPassword,
		From:     cfg.SMTPFrom,
	})

	processor := events.NewProcessor(
		repo,
		identityClient,
		emailSender,
		hub,
		cfg.StorefrontBaseURL,
		cfg.AdminBaseURL,
		cfg.AdminAlertEmail,
	)

	if cfg.RabbitMQURL != "" {
		consumer, err := events.NewConsumer(cfg.RabbitMQURL, processor)
		if err != nil {
			log.Fatalf("failed to create notification event consumer: %v", err)
		}
		go func() {
			if err := consumer.Run(ctx); err != nil {
				log.Printf("notification event consumer stopped: %v", err)
			}
		}()
	} else {
		log.Printf("RABBITMQ_URL not set; notification event consumer is disabled")
	}

	grpcServer := grpc.NewServer()
	notificationv1.RegisterNotificationServiceServer(grpcServer, notifgrpc.NewServer(repo, identityClient, hub))

	healthMux := http.NewServeMux()
	healthMux.Handle("/healthz", internalhttp.NewHealthHandler("notification-service"))
	httpServer := &http.Server{Addr: cfg.HTTPAddr, Handler: healthMux}

	errCh := make(chan error, 2)
	go func() {
		lis, err := net.Listen("tcp", cfg.GRPCAddr)
		if err != nil {
			errCh <- fmt.Errorf("grpc listen on %s: %w", cfg.GRPCAddr, err)
			return
		}
		log.Printf("notification-service gRPC listening on %s", cfg.GRPCAddr)
		errCh <- grpcServer.Serve(lis)
	}()

	go func() {
		log.Printf("notification-service HTTP listening on %s", cfg.HTTPAddr)
		errCh <- httpServer.ListenAndServe()
	}()

	select {
	case <-ctx.Done():
		log.Printf("shutdown signal received; stopping notification-service")
		grpcServer.GracefulStop()
		_ = httpServer.Close()
	case err := <-errCh:
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("server failed: %v", err)
		}
	}
}
