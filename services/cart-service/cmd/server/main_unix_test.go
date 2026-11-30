//go:build unix

package main

import (
	"context"
	"net/http"
	"os"
	"syscall"
	"testing"
	"time"

	"ecommerce.local/cart-service/internal/config"
	cartv1 "ecommerce.local/contracts/go/cart/v1"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
)

func TestApplicationShutsDownBothServersOnSIGTERM(t *testing.T) {
	cfg := &config.Config{
		GRPCAddr: "127.0.0.1:0",
		HTTPAddr: ":0",
	}
	addresses := make(chan [2]string, 1)
	done := make(chan error, 1)
	terminated := false
	t.Cleanup(func() {
		if terminated {
			return
		}
		_ = syscall.Kill(os.Getpid(), syscall.SIGTERM)
		select {
		case <-done:
		case <-time.After(2 * time.Second):
			t.Errorf("application did not stop during test cleanup")
		}
	})
	go func() {
		done <- runWithSignal(cfg, func(context.Context, *config.Config) (cartv1.CartServiceServer, func(), error) {
			return signalTestCartService{}, func() {}, nil
		}, func(grpcAddress, httpAddress string) {
			addresses <- [2]string{grpcAddress, httpAddress}
		})
	}()

	var serverAddresses [2]string
	select {
	case serverAddresses = <-addresses:
	case <-time.After(2 * time.Second):
		t.Fatal("application did not publish listener addresses")
	}

	client := &http.Client{Timeout: 100 * time.Millisecond}
	waitForReady(t, func() bool {
		healthResponse, err := client.Get("http://" + serverAddresses[1] + "/healthz")
		if err != nil {
			return false
		}
		_ = healthResponse.Body.Close()
		if healthResponse.StatusCode != http.StatusOK {
			return false
		}

		conn, err := grpc.NewClient("passthrough:///"+serverAddresses[0], grpc.WithTransportCredentials(insecure.NewCredentials()))
		if err != nil {
			return false
		}
		defer conn.Close()
		callCtx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
		defer cancel()
		_, err = cartv1.NewCartServiceClient(conn).GetCart(callCtx, &cartv1.GetCartRequest{UserId: "signal-test"})
		return err == nil
	})

	if err := syscall.Kill(os.Getpid(), syscall.SIGTERM); err != nil {
		t.Fatalf("send SIGTERM: %v", err)
	}
	terminated = true
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("run() after SIGTERM = %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("application did not stop after SIGTERM")
	}

	assertClosedEventually(t, serverAddresses[0])
	assertClosedEventually(t, serverAddresses[1])
}
