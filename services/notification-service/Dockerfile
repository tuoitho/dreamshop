FROM golang:1.24-alpine AS builder

ENV GOWORK=off
WORKDIR /app
COPY contracts/go ./contracts/go
COPY services/notification-service/go.mod services/notification-service/go.sum ./services/notification-service/

WORKDIR /app/services/notification-service
RUN go mod download

COPY services/notification-service ./
RUN CGO_ENABLED=0 go build -o /notification-server ./cmd/server

FROM alpine:3.20
RUN adduser -D -u 10001 appuser
USER appuser
WORKDIR /app
COPY --from=builder /notification-server /app/notification-server

ENV HTTP_ADDR=":8087"
ENV GRPC_ADDR="0.0.0.0:50057"
ENV IDENTITY_GRPC_ADDR="identity-service:50054"
ENV IDENTITY_GRPC_TIMEOUT="500ms"
EXPOSE 8087 50057

CMD ["/app/notification-server"]
