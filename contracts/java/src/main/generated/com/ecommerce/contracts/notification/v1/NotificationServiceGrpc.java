package com.ecommerce.contracts.notification.v1;

import static io.grpc.MethodDescriptor.generateFullMethodName;

/**
 */
@javax.annotation.Generated(
    value = "by gRPC proto compiler (version 1.65.1)",
    comments = "Source: notification/v1/notification.proto")
@io.grpc.stub.annotations.GrpcGenerated
public final class NotificationServiceGrpc {

  private NotificationServiceGrpc() {}

  public static final java.lang.String SERVICE_NAME = "ecommerce.notification.v1.NotificationService";

  // Static method descriptors that strictly reflect the proto.
  private static volatile io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.ListNotificationsRequest,
      com.ecommerce.contracts.notification.v1.ListNotificationsResponse> getListNotificationsMethod;

  @io.grpc.stub.annotations.RpcMethod(
      fullMethodName = SERVICE_NAME + '/' + "ListNotifications",
      requestType = com.ecommerce.contracts.notification.v1.ListNotificationsRequest.class,
      responseType = com.ecommerce.contracts.notification.v1.ListNotificationsResponse.class,
      methodType = io.grpc.MethodDescriptor.MethodType.UNARY)
  public static io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.ListNotificationsRequest,
      com.ecommerce.contracts.notification.v1.ListNotificationsResponse> getListNotificationsMethod() {
    io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.ListNotificationsRequest, com.ecommerce.contracts.notification.v1.ListNotificationsResponse> getListNotificationsMethod;
    if ((getListNotificationsMethod = NotificationServiceGrpc.getListNotificationsMethod) == null) {
      synchronized (NotificationServiceGrpc.class) {
        if ((getListNotificationsMethod = NotificationServiceGrpc.getListNotificationsMethod) == null) {
          NotificationServiceGrpc.getListNotificationsMethod = getListNotificationsMethod =
              io.grpc.MethodDescriptor.<com.ecommerce.contracts.notification.v1.ListNotificationsRequest, com.ecommerce.contracts.notification.v1.ListNotificationsResponse>newBuilder()
              .setType(io.grpc.MethodDescriptor.MethodType.UNARY)
              .setFullMethodName(generateFullMethodName(SERVICE_NAME, "ListNotifications"))
              .setSampledToLocalTracing(true)
              .setRequestMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.ListNotificationsRequest.getDefaultInstance()))
              .setResponseMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.ListNotificationsResponse.getDefaultInstance()))
              .setSchemaDescriptor(new NotificationServiceMethodDescriptorSupplier("ListNotifications"))
              .build();
        }
      }
    }
    return getListNotificationsMethod;
  }

  private static volatile io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.GetUnreadCountRequest,
      com.ecommerce.contracts.notification.v1.GetUnreadCountResponse> getGetUnreadCountMethod;

  @io.grpc.stub.annotations.RpcMethod(
      fullMethodName = SERVICE_NAME + '/' + "GetUnreadCount",
      requestType = com.ecommerce.contracts.notification.v1.GetUnreadCountRequest.class,
      responseType = com.ecommerce.contracts.notification.v1.GetUnreadCountResponse.class,
      methodType = io.grpc.MethodDescriptor.MethodType.UNARY)
  public static io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.GetUnreadCountRequest,
      com.ecommerce.contracts.notification.v1.GetUnreadCountResponse> getGetUnreadCountMethod() {
    io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.GetUnreadCountRequest, com.ecommerce.contracts.notification.v1.GetUnreadCountResponse> getGetUnreadCountMethod;
    if ((getGetUnreadCountMethod = NotificationServiceGrpc.getGetUnreadCountMethod) == null) {
      synchronized (NotificationServiceGrpc.class) {
        if ((getGetUnreadCountMethod = NotificationServiceGrpc.getGetUnreadCountMethod) == null) {
          NotificationServiceGrpc.getGetUnreadCountMethod = getGetUnreadCountMethod =
              io.grpc.MethodDescriptor.<com.ecommerce.contracts.notification.v1.GetUnreadCountRequest, com.ecommerce.contracts.notification.v1.GetUnreadCountResponse>newBuilder()
              .setType(io.grpc.MethodDescriptor.MethodType.UNARY)
              .setFullMethodName(generateFullMethodName(SERVICE_NAME, "GetUnreadCount"))
              .setSampledToLocalTracing(true)
              .setRequestMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.GetUnreadCountRequest.getDefaultInstance()))
              .setResponseMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.GetUnreadCountResponse.getDefaultInstance()))
              .setSchemaDescriptor(new NotificationServiceMethodDescriptorSupplier("GetUnreadCount"))
              .build();
        }
      }
    }
    return getGetUnreadCountMethod;
  }

  private static volatile io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.MarkNotificationReadRequest,
      com.ecommerce.contracts.notification.v1.MarkNotificationReadResponse> getMarkNotificationReadMethod;

  @io.grpc.stub.annotations.RpcMethod(
      fullMethodName = SERVICE_NAME + '/' + "MarkNotificationRead",
      requestType = com.ecommerce.contracts.notification.v1.MarkNotificationReadRequest.class,
      responseType = com.ecommerce.contracts.notification.v1.MarkNotificationReadResponse.class,
      methodType = io.grpc.MethodDescriptor.MethodType.UNARY)
  public static io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.MarkNotificationReadRequest,
      com.ecommerce.contracts.notification.v1.MarkNotificationReadResponse> getMarkNotificationReadMethod() {
    io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.MarkNotificationReadRequest, com.ecommerce.contracts.notification.v1.MarkNotificationReadResponse> getMarkNotificationReadMethod;
    if ((getMarkNotificationReadMethod = NotificationServiceGrpc.getMarkNotificationReadMethod) == null) {
      synchronized (NotificationServiceGrpc.class) {
        if ((getMarkNotificationReadMethod = NotificationServiceGrpc.getMarkNotificationReadMethod) == null) {
          NotificationServiceGrpc.getMarkNotificationReadMethod = getMarkNotificationReadMethod =
              io.grpc.MethodDescriptor.<com.ecommerce.contracts.notification.v1.MarkNotificationReadRequest, com.ecommerce.contracts.notification.v1.MarkNotificationReadResponse>newBuilder()
              .setType(io.grpc.MethodDescriptor.MethodType.UNARY)
              .setFullMethodName(generateFullMethodName(SERVICE_NAME, "MarkNotificationRead"))
              .setSampledToLocalTracing(true)
              .setRequestMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.MarkNotificationReadRequest.getDefaultInstance()))
              .setResponseMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.MarkNotificationReadResponse.getDefaultInstance()))
              .setSchemaDescriptor(new NotificationServiceMethodDescriptorSupplier("MarkNotificationRead"))
              .build();
        }
      }
    }
    return getMarkNotificationReadMethod;
  }

  private static volatile io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadRequest,
      com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadResponse> getMarkAllNotificationsReadMethod;

  @io.grpc.stub.annotations.RpcMethod(
      fullMethodName = SERVICE_NAME + '/' + "MarkAllNotificationsRead",
      requestType = com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadRequest.class,
      responseType = com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadResponse.class,
      methodType = io.grpc.MethodDescriptor.MethodType.UNARY)
  public static io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadRequest,
      com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadResponse> getMarkAllNotificationsReadMethod() {
    io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadRequest, com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadResponse> getMarkAllNotificationsReadMethod;
    if ((getMarkAllNotificationsReadMethod = NotificationServiceGrpc.getMarkAllNotificationsReadMethod) == null) {
      synchronized (NotificationServiceGrpc.class) {
        if ((getMarkAllNotificationsReadMethod = NotificationServiceGrpc.getMarkAllNotificationsReadMethod) == null) {
          NotificationServiceGrpc.getMarkAllNotificationsReadMethod = getMarkAllNotificationsReadMethod =
              io.grpc.MethodDescriptor.<com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadRequest, com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadResponse>newBuilder()
              .setType(io.grpc.MethodDescriptor.MethodType.UNARY)
              .setFullMethodName(generateFullMethodName(SERVICE_NAME, "MarkAllNotificationsRead"))
              .setSampledToLocalTracing(true)
              .setRequestMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadRequest.getDefaultInstance()))
              .setResponseMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadResponse.getDefaultInstance()))
              .setSchemaDescriptor(new NotificationServiceMethodDescriptorSupplier("MarkAllNotificationsRead"))
              .build();
        }
      }
    }
    return getMarkAllNotificationsReadMethod;
  }

  private static volatile io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.ListAdminNotificationsRequest,
      com.ecommerce.contracts.notification.v1.ListAdminNotificationsResponse> getListAdminNotificationsMethod;

  @io.grpc.stub.annotations.RpcMethod(
      fullMethodName = SERVICE_NAME + '/' + "ListAdminNotifications",
      requestType = com.ecommerce.contracts.notification.v1.ListAdminNotificationsRequest.class,
      responseType = com.ecommerce.contracts.notification.v1.ListAdminNotificationsResponse.class,
      methodType = io.grpc.MethodDescriptor.MethodType.UNARY)
  public static io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.ListAdminNotificationsRequest,
      com.ecommerce.contracts.notification.v1.ListAdminNotificationsResponse> getListAdminNotificationsMethod() {
    io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.ListAdminNotificationsRequest, com.ecommerce.contracts.notification.v1.ListAdminNotificationsResponse> getListAdminNotificationsMethod;
    if ((getListAdminNotificationsMethod = NotificationServiceGrpc.getListAdminNotificationsMethod) == null) {
      synchronized (NotificationServiceGrpc.class) {
        if ((getListAdminNotificationsMethod = NotificationServiceGrpc.getListAdminNotificationsMethod) == null) {
          NotificationServiceGrpc.getListAdminNotificationsMethod = getListAdminNotificationsMethod =
              io.grpc.MethodDescriptor.<com.ecommerce.contracts.notification.v1.ListAdminNotificationsRequest, com.ecommerce.contracts.notification.v1.ListAdminNotificationsResponse>newBuilder()
              .setType(io.grpc.MethodDescriptor.MethodType.UNARY)
              .setFullMethodName(generateFullMethodName(SERVICE_NAME, "ListAdminNotifications"))
              .setSampledToLocalTracing(true)
              .setRequestMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.ListAdminNotificationsRequest.getDefaultInstance()))
              .setResponseMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.ListAdminNotificationsResponse.getDefaultInstance()))
              .setSchemaDescriptor(new NotificationServiceMethodDescriptorSupplier("ListAdminNotifications"))
              .build();
        }
      }
    }
    return getListAdminNotificationsMethod;
  }

  private static volatile io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.GetAdminUnreadCountRequest,
      com.ecommerce.contracts.notification.v1.GetAdminUnreadCountResponse> getGetAdminUnreadCountMethod;

  @io.grpc.stub.annotations.RpcMethod(
      fullMethodName = SERVICE_NAME + '/' + "GetAdminUnreadCount",
      requestType = com.ecommerce.contracts.notification.v1.GetAdminUnreadCountRequest.class,
      responseType = com.ecommerce.contracts.notification.v1.GetAdminUnreadCountResponse.class,
      methodType = io.grpc.MethodDescriptor.MethodType.UNARY)
  public static io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.GetAdminUnreadCountRequest,
      com.ecommerce.contracts.notification.v1.GetAdminUnreadCountResponse> getGetAdminUnreadCountMethod() {
    io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.GetAdminUnreadCountRequest, com.ecommerce.contracts.notification.v1.GetAdminUnreadCountResponse> getGetAdminUnreadCountMethod;
    if ((getGetAdminUnreadCountMethod = NotificationServiceGrpc.getGetAdminUnreadCountMethod) == null) {
      synchronized (NotificationServiceGrpc.class) {
        if ((getGetAdminUnreadCountMethod = NotificationServiceGrpc.getGetAdminUnreadCountMethod) == null) {
          NotificationServiceGrpc.getGetAdminUnreadCountMethod = getGetAdminUnreadCountMethod =
              io.grpc.MethodDescriptor.<com.ecommerce.contracts.notification.v1.GetAdminUnreadCountRequest, com.ecommerce.contracts.notification.v1.GetAdminUnreadCountResponse>newBuilder()
              .setType(io.grpc.MethodDescriptor.MethodType.UNARY)
              .setFullMethodName(generateFullMethodName(SERVICE_NAME, "GetAdminUnreadCount"))
              .setSampledToLocalTracing(true)
              .setRequestMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.GetAdminUnreadCountRequest.getDefaultInstance()))
              .setResponseMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.GetAdminUnreadCountResponse.getDefaultInstance()))
              .setSchemaDescriptor(new NotificationServiceMethodDescriptorSupplier("GetAdminUnreadCount"))
              .build();
        }
      }
    }
    return getGetAdminUnreadCountMethod;
  }

  private static volatile io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadRequest,
      com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadResponse> getMarkAdminNotificationReadMethod;

  @io.grpc.stub.annotations.RpcMethod(
      fullMethodName = SERVICE_NAME + '/' + "MarkAdminNotificationRead",
      requestType = com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadRequest.class,
      responseType = com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadResponse.class,
      methodType = io.grpc.MethodDescriptor.MethodType.UNARY)
  public static io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadRequest,
      com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadResponse> getMarkAdminNotificationReadMethod() {
    io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadRequest, com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadResponse> getMarkAdminNotificationReadMethod;
    if ((getMarkAdminNotificationReadMethod = NotificationServiceGrpc.getMarkAdminNotificationReadMethod) == null) {
      synchronized (NotificationServiceGrpc.class) {
        if ((getMarkAdminNotificationReadMethod = NotificationServiceGrpc.getMarkAdminNotificationReadMethod) == null) {
          NotificationServiceGrpc.getMarkAdminNotificationReadMethod = getMarkAdminNotificationReadMethod =
              io.grpc.MethodDescriptor.<com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadRequest, com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadResponse>newBuilder()
              .setType(io.grpc.MethodDescriptor.MethodType.UNARY)
              .setFullMethodName(generateFullMethodName(SERVICE_NAME, "MarkAdminNotificationRead"))
              .setSampledToLocalTracing(true)
              .setRequestMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadRequest.getDefaultInstance()))
              .setResponseMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadResponse.getDefaultInstance()))
              .setSchemaDescriptor(new NotificationServiceMethodDescriptorSupplier("MarkAdminNotificationRead"))
              .build();
        }
      }
    }
    return getMarkAdminNotificationReadMethod;
  }

  private static volatile io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadRequest,
      com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadResponse> getMarkAllAdminNotificationsReadMethod;

  @io.grpc.stub.annotations.RpcMethod(
      fullMethodName = SERVICE_NAME + '/' + "MarkAllAdminNotificationsRead",
      requestType = com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadRequest.class,
      responseType = com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadResponse.class,
      methodType = io.grpc.MethodDescriptor.MethodType.UNARY)
  public static io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadRequest,
      com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadResponse> getMarkAllAdminNotificationsReadMethod() {
    io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadRequest, com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadResponse> getMarkAllAdminNotificationsReadMethod;
    if ((getMarkAllAdminNotificationsReadMethod = NotificationServiceGrpc.getMarkAllAdminNotificationsReadMethod) == null) {
      synchronized (NotificationServiceGrpc.class) {
        if ((getMarkAllAdminNotificationsReadMethod = NotificationServiceGrpc.getMarkAllAdminNotificationsReadMethod) == null) {
          NotificationServiceGrpc.getMarkAllAdminNotificationsReadMethod = getMarkAllAdminNotificationsReadMethod =
              io.grpc.MethodDescriptor.<com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadRequest, com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadResponse>newBuilder()
              .setType(io.grpc.MethodDescriptor.MethodType.UNARY)
              .setFullMethodName(generateFullMethodName(SERVICE_NAME, "MarkAllAdminNotificationsRead"))
              .setSampledToLocalTracing(true)
              .setRequestMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadRequest.getDefaultInstance()))
              .setResponseMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadResponse.getDefaultInstance()))
              .setSchemaDescriptor(new NotificationServiceMethodDescriptorSupplier("MarkAllAdminNotificationsRead"))
              .build();
        }
      }
    }
    return getMarkAllAdminNotificationsReadMethod;
  }

  private static volatile io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.CreateWebSocketTicketRequest,
      com.ecommerce.contracts.notification.v1.CreateWebSocketTicketResponse> getCreateWebSocketTicketMethod;

  @io.grpc.stub.annotations.RpcMethod(
      fullMethodName = SERVICE_NAME + '/' + "CreateWebSocketTicket",
      requestType = com.ecommerce.contracts.notification.v1.CreateWebSocketTicketRequest.class,
      responseType = com.ecommerce.contracts.notification.v1.CreateWebSocketTicketResponse.class,
      methodType = io.grpc.MethodDescriptor.MethodType.UNARY)
  public static io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.CreateWebSocketTicketRequest,
      com.ecommerce.contracts.notification.v1.CreateWebSocketTicketResponse> getCreateWebSocketTicketMethod() {
    io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.CreateWebSocketTicketRequest, com.ecommerce.contracts.notification.v1.CreateWebSocketTicketResponse> getCreateWebSocketTicketMethod;
    if ((getCreateWebSocketTicketMethod = NotificationServiceGrpc.getCreateWebSocketTicketMethod) == null) {
      synchronized (NotificationServiceGrpc.class) {
        if ((getCreateWebSocketTicketMethod = NotificationServiceGrpc.getCreateWebSocketTicketMethod) == null) {
          NotificationServiceGrpc.getCreateWebSocketTicketMethod = getCreateWebSocketTicketMethod =
              io.grpc.MethodDescriptor.<com.ecommerce.contracts.notification.v1.CreateWebSocketTicketRequest, com.ecommerce.contracts.notification.v1.CreateWebSocketTicketResponse>newBuilder()
              .setType(io.grpc.MethodDescriptor.MethodType.UNARY)
              .setFullMethodName(generateFullMethodName(SERVICE_NAME, "CreateWebSocketTicket"))
              .setSampledToLocalTracing(true)
              .setRequestMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.CreateWebSocketTicketRequest.getDefaultInstance()))
              .setResponseMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.CreateWebSocketTicketResponse.getDefaultInstance()))
              .setSchemaDescriptor(new NotificationServiceMethodDescriptorSupplier("CreateWebSocketTicket"))
              .build();
        }
      }
    }
    return getCreateWebSocketTicketMethod;
  }

  private static volatile io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.StreamNotificationsRequest,
      com.ecommerce.contracts.notification.v1.StreamNotificationsResponse> getStreamNotificationsMethod;

  @io.grpc.stub.annotations.RpcMethod(
      fullMethodName = SERVICE_NAME + '/' + "StreamNotifications",
      requestType = com.ecommerce.contracts.notification.v1.StreamNotificationsRequest.class,
      responseType = com.ecommerce.contracts.notification.v1.StreamNotificationsResponse.class,
      methodType = io.grpc.MethodDescriptor.MethodType.SERVER_STREAMING)
  public static io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.StreamNotificationsRequest,
      com.ecommerce.contracts.notification.v1.StreamNotificationsResponse> getStreamNotificationsMethod() {
    io.grpc.MethodDescriptor<com.ecommerce.contracts.notification.v1.StreamNotificationsRequest, com.ecommerce.contracts.notification.v1.StreamNotificationsResponse> getStreamNotificationsMethod;
    if ((getStreamNotificationsMethod = NotificationServiceGrpc.getStreamNotificationsMethod) == null) {
      synchronized (NotificationServiceGrpc.class) {
        if ((getStreamNotificationsMethod = NotificationServiceGrpc.getStreamNotificationsMethod) == null) {
          NotificationServiceGrpc.getStreamNotificationsMethod = getStreamNotificationsMethod =
              io.grpc.MethodDescriptor.<com.ecommerce.contracts.notification.v1.StreamNotificationsRequest, com.ecommerce.contracts.notification.v1.StreamNotificationsResponse>newBuilder()
              .setType(io.grpc.MethodDescriptor.MethodType.SERVER_STREAMING)
              .setFullMethodName(generateFullMethodName(SERVICE_NAME, "StreamNotifications"))
              .setSampledToLocalTracing(true)
              .setRequestMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.StreamNotificationsRequest.getDefaultInstance()))
              .setResponseMarshaller(io.grpc.protobuf.ProtoUtils.marshaller(
                  com.ecommerce.contracts.notification.v1.StreamNotificationsResponse.getDefaultInstance()))
              .setSchemaDescriptor(new NotificationServiceMethodDescriptorSupplier("StreamNotifications"))
              .build();
        }
      }
    }
    return getStreamNotificationsMethod;
  }

  /**
   * Creates a new async stub that supports all call types for the service
   */
  public static NotificationServiceStub newStub(io.grpc.Channel channel) {
    io.grpc.stub.AbstractStub.StubFactory<NotificationServiceStub> factory =
      new io.grpc.stub.AbstractStub.StubFactory<NotificationServiceStub>() {
        @java.lang.Override
        public NotificationServiceStub newStub(io.grpc.Channel channel, io.grpc.CallOptions callOptions) {
          return new NotificationServiceStub(channel, callOptions);
        }
      };
    return NotificationServiceStub.newStub(factory, channel);
  }

  /**
   * Creates a new blocking-style stub that supports unary and streaming output calls on the service
   */
  public static NotificationServiceBlockingStub newBlockingStub(
      io.grpc.Channel channel) {
    io.grpc.stub.AbstractStub.StubFactory<NotificationServiceBlockingStub> factory =
      new io.grpc.stub.AbstractStub.StubFactory<NotificationServiceBlockingStub>() {
        @java.lang.Override
        public NotificationServiceBlockingStub newStub(io.grpc.Channel channel, io.grpc.CallOptions callOptions) {
          return new NotificationServiceBlockingStub(channel, callOptions);
        }
      };
    return NotificationServiceBlockingStub.newStub(factory, channel);
  }

  /**
   * Creates a new ListenableFuture-style stub that supports unary calls on the service
   */
  public static NotificationServiceFutureStub newFutureStub(
      io.grpc.Channel channel) {
    io.grpc.stub.AbstractStub.StubFactory<NotificationServiceFutureStub> factory =
      new io.grpc.stub.AbstractStub.StubFactory<NotificationServiceFutureStub>() {
        @java.lang.Override
        public NotificationServiceFutureStub newStub(io.grpc.Channel channel, io.grpc.CallOptions callOptions) {
          return new NotificationServiceFutureStub(channel, callOptions);
        }
      };
    return NotificationServiceFutureStub.newStub(factory, channel);
  }

  /**
   */
  public interface AsyncService {

    /**
     */
    default void listNotifications(com.ecommerce.contracts.notification.v1.ListNotificationsRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.ListNotificationsResponse> responseObserver) {
      io.grpc.stub.ServerCalls.asyncUnimplementedUnaryCall(getListNotificationsMethod(), responseObserver);
    }

    /**
     */
    default void getUnreadCount(com.ecommerce.contracts.notification.v1.GetUnreadCountRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.GetUnreadCountResponse> responseObserver) {
      io.grpc.stub.ServerCalls.asyncUnimplementedUnaryCall(getGetUnreadCountMethod(), responseObserver);
    }

    /**
     */
    default void markNotificationRead(com.ecommerce.contracts.notification.v1.MarkNotificationReadRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.MarkNotificationReadResponse> responseObserver) {
      io.grpc.stub.ServerCalls.asyncUnimplementedUnaryCall(getMarkNotificationReadMethod(), responseObserver);
    }

    /**
     */
    default void markAllNotificationsRead(com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadResponse> responseObserver) {
      io.grpc.stub.ServerCalls.asyncUnimplementedUnaryCall(getMarkAllNotificationsReadMethod(), responseObserver);
    }

    /**
     */
    default void listAdminNotifications(com.ecommerce.contracts.notification.v1.ListAdminNotificationsRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.ListAdminNotificationsResponse> responseObserver) {
      io.grpc.stub.ServerCalls.asyncUnimplementedUnaryCall(getListAdminNotificationsMethod(), responseObserver);
    }

    /**
     */
    default void getAdminUnreadCount(com.ecommerce.contracts.notification.v1.GetAdminUnreadCountRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.GetAdminUnreadCountResponse> responseObserver) {
      io.grpc.stub.ServerCalls.asyncUnimplementedUnaryCall(getGetAdminUnreadCountMethod(), responseObserver);
    }

    /**
     */
    default void markAdminNotificationRead(com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadResponse> responseObserver) {
      io.grpc.stub.ServerCalls.asyncUnimplementedUnaryCall(getMarkAdminNotificationReadMethod(), responseObserver);
    }

    /**
     */
    default void markAllAdminNotificationsRead(com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadResponse> responseObserver) {
      io.grpc.stub.ServerCalls.asyncUnimplementedUnaryCall(getMarkAllAdminNotificationsReadMethod(), responseObserver);
    }

    /**
     */
    default void createWebSocketTicket(com.ecommerce.contracts.notification.v1.CreateWebSocketTicketRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.CreateWebSocketTicketResponse> responseObserver) {
      io.grpc.stub.ServerCalls.asyncUnimplementedUnaryCall(getCreateWebSocketTicketMethod(), responseObserver);
    }

    /**
     */
    default void streamNotifications(com.ecommerce.contracts.notification.v1.StreamNotificationsRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.StreamNotificationsResponse> responseObserver) {
      io.grpc.stub.ServerCalls.asyncUnimplementedUnaryCall(getStreamNotificationsMethod(), responseObserver);
    }
  }

  /**
   * Base class for the server implementation of the service NotificationService.
   */
  public static abstract class NotificationServiceImplBase
      implements io.grpc.BindableService, AsyncService {

    @java.lang.Override public final io.grpc.ServerServiceDefinition bindService() {
      return NotificationServiceGrpc.bindService(this);
    }
  }

  /**
   * A stub to allow clients to do asynchronous rpc calls to service NotificationService.
   */
  public static final class NotificationServiceStub
      extends io.grpc.stub.AbstractAsyncStub<NotificationServiceStub> {
    private NotificationServiceStub(
        io.grpc.Channel channel, io.grpc.CallOptions callOptions) {
      super(channel, callOptions);
    }

    @java.lang.Override
    protected NotificationServiceStub build(
        io.grpc.Channel channel, io.grpc.CallOptions callOptions) {
      return new NotificationServiceStub(channel, callOptions);
    }

    /**
     */
    public void listNotifications(com.ecommerce.contracts.notification.v1.ListNotificationsRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.ListNotificationsResponse> responseObserver) {
      io.grpc.stub.ClientCalls.asyncUnaryCall(
          getChannel().newCall(getListNotificationsMethod(), getCallOptions()), request, responseObserver);
    }

    /**
     */
    public void getUnreadCount(com.ecommerce.contracts.notification.v1.GetUnreadCountRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.GetUnreadCountResponse> responseObserver) {
      io.grpc.stub.ClientCalls.asyncUnaryCall(
          getChannel().newCall(getGetUnreadCountMethod(), getCallOptions()), request, responseObserver);
    }

    /**
     */
    public void markNotificationRead(com.ecommerce.contracts.notification.v1.MarkNotificationReadRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.MarkNotificationReadResponse> responseObserver) {
      io.grpc.stub.ClientCalls.asyncUnaryCall(
          getChannel().newCall(getMarkNotificationReadMethod(), getCallOptions()), request, responseObserver);
    }

    /**
     */
    public void markAllNotificationsRead(com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadResponse> responseObserver) {
      io.grpc.stub.ClientCalls.asyncUnaryCall(
          getChannel().newCall(getMarkAllNotificationsReadMethod(), getCallOptions()), request, responseObserver);
    }

    /**
     */
    public void listAdminNotifications(com.ecommerce.contracts.notification.v1.ListAdminNotificationsRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.ListAdminNotificationsResponse> responseObserver) {
      io.grpc.stub.ClientCalls.asyncUnaryCall(
          getChannel().newCall(getListAdminNotificationsMethod(), getCallOptions()), request, responseObserver);
    }

    /**
     */
    public void getAdminUnreadCount(com.ecommerce.contracts.notification.v1.GetAdminUnreadCountRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.GetAdminUnreadCountResponse> responseObserver) {
      io.grpc.stub.ClientCalls.asyncUnaryCall(
          getChannel().newCall(getGetAdminUnreadCountMethod(), getCallOptions()), request, responseObserver);
    }

    /**
     */
    public void markAdminNotificationRead(com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadResponse> responseObserver) {
      io.grpc.stub.ClientCalls.asyncUnaryCall(
          getChannel().newCall(getMarkAdminNotificationReadMethod(), getCallOptions()), request, responseObserver);
    }

    /**
     */
    public void markAllAdminNotificationsRead(com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadResponse> responseObserver) {
      io.grpc.stub.ClientCalls.asyncUnaryCall(
          getChannel().newCall(getMarkAllAdminNotificationsReadMethod(), getCallOptions()), request, responseObserver);
    }

    /**
     */
    public void createWebSocketTicket(com.ecommerce.contracts.notification.v1.CreateWebSocketTicketRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.CreateWebSocketTicketResponse> responseObserver) {
      io.grpc.stub.ClientCalls.asyncUnaryCall(
          getChannel().newCall(getCreateWebSocketTicketMethod(), getCallOptions()), request, responseObserver);
    }

    /**
     */
    public void streamNotifications(com.ecommerce.contracts.notification.v1.StreamNotificationsRequest request,
        io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.StreamNotificationsResponse> responseObserver) {
      io.grpc.stub.ClientCalls.asyncServerStreamingCall(
          getChannel().newCall(getStreamNotificationsMethod(), getCallOptions()), request, responseObserver);
    }
  }

  /**
   * A stub to allow clients to do synchronous rpc calls to service NotificationService.
   */
  public static final class NotificationServiceBlockingStub
      extends io.grpc.stub.AbstractBlockingStub<NotificationServiceBlockingStub> {
    private NotificationServiceBlockingStub(
        io.grpc.Channel channel, io.grpc.CallOptions callOptions) {
      super(channel, callOptions);
    }

    @java.lang.Override
    protected NotificationServiceBlockingStub build(
        io.grpc.Channel channel, io.grpc.CallOptions callOptions) {
      return new NotificationServiceBlockingStub(channel, callOptions);
    }

    /**
     */
    public com.ecommerce.contracts.notification.v1.ListNotificationsResponse listNotifications(com.ecommerce.contracts.notification.v1.ListNotificationsRequest request) {
      return io.grpc.stub.ClientCalls.blockingUnaryCall(
          getChannel(), getListNotificationsMethod(), getCallOptions(), request);
    }

    /**
     */
    public com.ecommerce.contracts.notification.v1.GetUnreadCountResponse getUnreadCount(com.ecommerce.contracts.notification.v1.GetUnreadCountRequest request) {
      return io.grpc.stub.ClientCalls.blockingUnaryCall(
          getChannel(), getGetUnreadCountMethod(), getCallOptions(), request);
    }

    /**
     */
    public com.ecommerce.contracts.notification.v1.MarkNotificationReadResponse markNotificationRead(com.ecommerce.contracts.notification.v1.MarkNotificationReadRequest request) {
      return io.grpc.stub.ClientCalls.blockingUnaryCall(
          getChannel(), getMarkNotificationReadMethod(), getCallOptions(), request);
    }

    /**
     */
    public com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadResponse markAllNotificationsRead(com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadRequest request) {
      return io.grpc.stub.ClientCalls.blockingUnaryCall(
          getChannel(), getMarkAllNotificationsReadMethod(), getCallOptions(), request);
    }

    /**
     */
    public com.ecommerce.contracts.notification.v1.ListAdminNotificationsResponse listAdminNotifications(com.ecommerce.contracts.notification.v1.ListAdminNotificationsRequest request) {
      return io.grpc.stub.ClientCalls.blockingUnaryCall(
          getChannel(), getListAdminNotificationsMethod(), getCallOptions(), request);
    }

    /**
     */
    public com.ecommerce.contracts.notification.v1.GetAdminUnreadCountResponse getAdminUnreadCount(com.ecommerce.contracts.notification.v1.GetAdminUnreadCountRequest request) {
      return io.grpc.stub.ClientCalls.blockingUnaryCall(
          getChannel(), getGetAdminUnreadCountMethod(), getCallOptions(), request);
    }

    /**
     */
    public com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadResponse markAdminNotificationRead(com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadRequest request) {
      return io.grpc.stub.ClientCalls.blockingUnaryCall(
          getChannel(), getMarkAdminNotificationReadMethod(), getCallOptions(), request);
    }

    /**
     */
    public com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadResponse markAllAdminNotificationsRead(com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadRequest request) {
      return io.grpc.stub.ClientCalls.blockingUnaryCall(
          getChannel(), getMarkAllAdminNotificationsReadMethod(), getCallOptions(), request);
    }

    /**
     */
    public com.ecommerce.contracts.notification.v1.CreateWebSocketTicketResponse createWebSocketTicket(com.ecommerce.contracts.notification.v1.CreateWebSocketTicketRequest request) {
      return io.grpc.stub.ClientCalls.blockingUnaryCall(
          getChannel(), getCreateWebSocketTicketMethod(), getCallOptions(), request);
    }

    /**
     */
    public java.util.Iterator<com.ecommerce.contracts.notification.v1.StreamNotificationsResponse> streamNotifications(
        com.ecommerce.contracts.notification.v1.StreamNotificationsRequest request) {
      return io.grpc.stub.ClientCalls.blockingServerStreamingCall(
          getChannel(), getStreamNotificationsMethod(), getCallOptions(), request);
    }
  }

  /**
   * A stub to allow clients to do ListenableFuture-style rpc calls to service NotificationService.
   */
  public static final class NotificationServiceFutureStub
      extends io.grpc.stub.AbstractFutureStub<NotificationServiceFutureStub> {
    private NotificationServiceFutureStub(
        io.grpc.Channel channel, io.grpc.CallOptions callOptions) {
      super(channel, callOptions);
    }

    @java.lang.Override
    protected NotificationServiceFutureStub build(
        io.grpc.Channel channel, io.grpc.CallOptions callOptions) {
      return new NotificationServiceFutureStub(channel, callOptions);
    }

    /**
     */
    public com.google.common.util.concurrent.ListenableFuture<com.ecommerce.contracts.notification.v1.ListNotificationsResponse> listNotifications(
        com.ecommerce.contracts.notification.v1.ListNotificationsRequest request) {
      return io.grpc.stub.ClientCalls.futureUnaryCall(
          getChannel().newCall(getListNotificationsMethod(), getCallOptions()), request);
    }

    /**
     */
    public com.google.common.util.concurrent.ListenableFuture<com.ecommerce.contracts.notification.v1.GetUnreadCountResponse> getUnreadCount(
        com.ecommerce.contracts.notification.v1.GetUnreadCountRequest request) {
      return io.grpc.stub.ClientCalls.futureUnaryCall(
          getChannel().newCall(getGetUnreadCountMethod(), getCallOptions()), request);
    }

    /**
     */
    public com.google.common.util.concurrent.ListenableFuture<com.ecommerce.contracts.notification.v1.MarkNotificationReadResponse> markNotificationRead(
        com.ecommerce.contracts.notification.v1.MarkNotificationReadRequest request) {
      return io.grpc.stub.ClientCalls.futureUnaryCall(
          getChannel().newCall(getMarkNotificationReadMethod(), getCallOptions()), request);
    }

    /**
     */
    public com.google.common.util.concurrent.ListenableFuture<com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadResponse> markAllNotificationsRead(
        com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadRequest request) {
      return io.grpc.stub.ClientCalls.futureUnaryCall(
          getChannel().newCall(getMarkAllNotificationsReadMethod(), getCallOptions()), request);
    }

    /**
     */
    public com.google.common.util.concurrent.ListenableFuture<com.ecommerce.contracts.notification.v1.ListAdminNotificationsResponse> listAdminNotifications(
        com.ecommerce.contracts.notification.v1.ListAdminNotificationsRequest request) {
      return io.grpc.stub.ClientCalls.futureUnaryCall(
          getChannel().newCall(getListAdminNotificationsMethod(), getCallOptions()), request);
    }

    /**
     */
    public com.google.common.util.concurrent.ListenableFuture<com.ecommerce.contracts.notification.v1.GetAdminUnreadCountResponse> getAdminUnreadCount(
        com.ecommerce.contracts.notification.v1.GetAdminUnreadCountRequest request) {
      return io.grpc.stub.ClientCalls.futureUnaryCall(
          getChannel().newCall(getGetAdminUnreadCountMethod(), getCallOptions()), request);
    }

    /**
     */
    public com.google.common.util.concurrent.ListenableFuture<com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadResponse> markAdminNotificationRead(
        com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadRequest request) {
      return io.grpc.stub.ClientCalls.futureUnaryCall(
          getChannel().newCall(getMarkAdminNotificationReadMethod(), getCallOptions()), request);
    }

    /**
     */
    public com.google.common.util.concurrent.ListenableFuture<com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadResponse> markAllAdminNotificationsRead(
        com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadRequest request) {
      return io.grpc.stub.ClientCalls.futureUnaryCall(
          getChannel().newCall(getMarkAllAdminNotificationsReadMethod(), getCallOptions()), request);
    }

    /**
     */
    public com.google.common.util.concurrent.ListenableFuture<com.ecommerce.contracts.notification.v1.CreateWebSocketTicketResponse> createWebSocketTicket(
        com.ecommerce.contracts.notification.v1.CreateWebSocketTicketRequest request) {
      return io.grpc.stub.ClientCalls.futureUnaryCall(
          getChannel().newCall(getCreateWebSocketTicketMethod(), getCallOptions()), request);
    }
  }

  private static final int METHODID_LIST_NOTIFICATIONS = 0;
  private static final int METHODID_GET_UNREAD_COUNT = 1;
  private static final int METHODID_MARK_NOTIFICATION_READ = 2;
  private static final int METHODID_MARK_ALL_NOTIFICATIONS_READ = 3;
  private static final int METHODID_LIST_ADMIN_NOTIFICATIONS = 4;
  private static final int METHODID_GET_ADMIN_UNREAD_COUNT = 5;
  private static final int METHODID_MARK_ADMIN_NOTIFICATION_READ = 6;
  private static final int METHODID_MARK_ALL_ADMIN_NOTIFICATIONS_READ = 7;
  private static final int METHODID_CREATE_WEB_SOCKET_TICKET = 8;
  private static final int METHODID_STREAM_NOTIFICATIONS = 9;

  private static final class MethodHandlers<Req, Resp> implements
      io.grpc.stub.ServerCalls.UnaryMethod<Req, Resp>,
      io.grpc.stub.ServerCalls.ServerStreamingMethod<Req, Resp>,
      io.grpc.stub.ServerCalls.ClientStreamingMethod<Req, Resp>,
      io.grpc.stub.ServerCalls.BidiStreamingMethod<Req, Resp> {
    private final AsyncService serviceImpl;
    private final int methodId;

    MethodHandlers(AsyncService serviceImpl, int methodId) {
      this.serviceImpl = serviceImpl;
      this.methodId = methodId;
    }

    @java.lang.Override
    @java.lang.SuppressWarnings("unchecked")
    public void invoke(Req request, io.grpc.stub.StreamObserver<Resp> responseObserver) {
      switch (methodId) {
        case METHODID_LIST_NOTIFICATIONS:
          serviceImpl.listNotifications((com.ecommerce.contracts.notification.v1.ListNotificationsRequest) request,
              (io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.ListNotificationsResponse>) responseObserver);
          break;
        case METHODID_GET_UNREAD_COUNT:
          serviceImpl.getUnreadCount((com.ecommerce.contracts.notification.v1.GetUnreadCountRequest) request,
              (io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.GetUnreadCountResponse>) responseObserver);
          break;
        case METHODID_MARK_NOTIFICATION_READ:
          serviceImpl.markNotificationRead((com.ecommerce.contracts.notification.v1.MarkNotificationReadRequest) request,
              (io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.MarkNotificationReadResponse>) responseObserver);
          break;
        case METHODID_MARK_ALL_NOTIFICATIONS_READ:
          serviceImpl.markAllNotificationsRead((com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadRequest) request,
              (io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadResponse>) responseObserver);
          break;
        case METHODID_LIST_ADMIN_NOTIFICATIONS:
          serviceImpl.listAdminNotifications((com.ecommerce.contracts.notification.v1.ListAdminNotificationsRequest) request,
              (io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.ListAdminNotificationsResponse>) responseObserver);
          break;
        case METHODID_GET_ADMIN_UNREAD_COUNT:
          serviceImpl.getAdminUnreadCount((com.ecommerce.contracts.notification.v1.GetAdminUnreadCountRequest) request,
              (io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.GetAdminUnreadCountResponse>) responseObserver);
          break;
        case METHODID_MARK_ADMIN_NOTIFICATION_READ:
          serviceImpl.markAdminNotificationRead((com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadRequest) request,
              (io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadResponse>) responseObserver);
          break;
        case METHODID_MARK_ALL_ADMIN_NOTIFICATIONS_READ:
          serviceImpl.markAllAdminNotificationsRead((com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadRequest) request,
              (io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadResponse>) responseObserver);
          break;
        case METHODID_CREATE_WEB_SOCKET_TICKET:
          serviceImpl.createWebSocketTicket((com.ecommerce.contracts.notification.v1.CreateWebSocketTicketRequest) request,
              (io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.CreateWebSocketTicketResponse>) responseObserver);
          break;
        case METHODID_STREAM_NOTIFICATIONS:
          serviceImpl.streamNotifications((com.ecommerce.contracts.notification.v1.StreamNotificationsRequest) request,
              (io.grpc.stub.StreamObserver<com.ecommerce.contracts.notification.v1.StreamNotificationsResponse>) responseObserver);
          break;
        default:
          throw new AssertionError();
      }
    }

    @java.lang.Override
    @java.lang.SuppressWarnings("unchecked")
    public io.grpc.stub.StreamObserver<Req> invoke(
        io.grpc.stub.StreamObserver<Resp> responseObserver) {
      switch (methodId) {
        default:
          throw new AssertionError();
      }
    }
  }

  public static final io.grpc.ServerServiceDefinition bindService(AsyncService service) {
    return io.grpc.ServerServiceDefinition.builder(getServiceDescriptor())
        .addMethod(
          getListNotificationsMethod(),
          io.grpc.stub.ServerCalls.asyncUnaryCall(
            new MethodHandlers<
              com.ecommerce.contracts.notification.v1.ListNotificationsRequest,
              com.ecommerce.contracts.notification.v1.ListNotificationsResponse>(
                service, METHODID_LIST_NOTIFICATIONS)))
        .addMethod(
          getGetUnreadCountMethod(),
          io.grpc.stub.ServerCalls.asyncUnaryCall(
            new MethodHandlers<
              com.ecommerce.contracts.notification.v1.GetUnreadCountRequest,
              com.ecommerce.contracts.notification.v1.GetUnreadCountResponse>(
                service, METHODID_GET_UNREAD_COUNT)))
        .addMethod(
          getMarkNotificationReadMethod(),
          io.grpc.stub.ServerCalls.asyncUnaryCall(
            new MethodHandlers<
              com.ecommerce.contracts.notification.v1.MarkNotificationReadRequest,
              com.ecommerce.contracts.notification.v1.MarkNotificationReadResponse>(
                service, METHODID_MARK_NOTIFICATION_READ)))
        .addMethod(
          getMarkAllNotificationsReadMethod(),
          io.grpc.stub.ServerCalls.asyncUnaryCall(
            new MethodHandlers<
              com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadRequest,
              com.ecommerce.contracts.notification.v1.MarkAllNotificationsReadResponse>(
                service, METHODID_MARK_ALL_NOTIFICATIONS_READ)))
        .addMethod(
          getListAdminNotificationsMethod(),
          io.grpc.stub.ServerCalls.asyncUnaryCall(
            new MethodHandlers<
              com.ecommerce.contracts.notification.v1.ListAdminNotificationsRequest,
              com.ecommerce.contracts.notification.v1.ListAdminNotificationsResponse>(
                service, METHODID_LIST_ADMIN_NOTIFICATIONS)))
        .addMethod(
          getGetAdminUnreadCountMethod(),
          io.grpc.stub.ServerCalls.asyncUnaryCall(
            new MethodHandlers<
              com.ecommerce.contracts.notification.v1.GetAdminUnreadCountRequest,
              com.ecommerce.contracts.notification.v1.GetAdminUnreadCountResponse>(
                service, METHODID_GET_ADMIN_UNREAD_COUNT)))
        .addMethod(
          getMarkAdminNotificationReadMethod(),
          io.grpc.stub.ServerCalls.asyncUnaryCall(
            new MethodHandlers<
              com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadRequest,
              com.ecommerce.contracts.notification.v1.MarkAdminNotificationReadResponse>(
                service, METHODID_MARK_ADMIN_NOTIFICATION_READ)))
        .addMethod(
          getMarkAllAdminNotificationsReadMethod(),
          io.grpc.stub.ServerCalls.asyncUnaryCall(
            new MethodHandlers<
              com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadRequest,
              com.ecommerce.contracts.notification.v1.MarkAllAdminNotificationsReadResponse>(
                service, METHODID_MARK_ALL_ADMIN_NOTIFICATIONS_READ)))
        .addMethod(
          getCreateWebSocketTicketMethod(),
          io.grpc.stub.ServerCalls.asyncUnaryCall(
            new MethodHandlers<
              com.ecommerce.contracts.notification.v1.CreateWebSocketTicketRequest,
              com.ecommerce.contracts.notification.v1.CreateWebSocketTicketResponse>(
                service, METHODID_CREATE_WEB_SOCKET_TICKET)))
        .addMethod(
          getStreamNotificationsMethod(),
          io.grpc.stub.ServerCalls.asyncServerStreamingCall(
            new MethodHandlers<
              com.ecommerce.contracts.notification.v1.StreamNotificationsRequest,
              com.ecommerce.contracts.notification.v1.StreamNotificationsResponse>(
                service, METHODID_STREAM_NOTIFICATIONS)))
        .build();
  }

  private static abstract class NotificationServiceBaseDescriptorSupplier
      implements io.grpc.protobuf.ProtoFileDescriptorSupplier, io.grpc.protobuf.ProtoServiceDescriptorSupplier {
    NotificationServiceBaseDescriptorSupplier() {}

    @java.lang.Override
    public com.google.protobuf.Descriptors.FileDescriptor getFileDescriptor() {
      return com.ecommerce.contracts.notification.v1.Notification.getDescriptor();
    }

    @java.lang.Override
    public com.google.protobuf.Descriptors.ServiceDescriptor getServiceDescriptor() {
      return getFileDescriptor().findServiceByName("NotificationService");
    }
  }

  private static final class NotificationServiceFileDescriptorSupplier
      extends NotificationServiceBaseDescriptorSupplier {
    NotificationServiceFileDescriptorSupplier() {}
  }

  private static final class NotificationServiceMethodDescriptorSupplier
      extends NotificationServiceBaseDescriptorSupplier
      implements io.grpc.protobuf.ProtoMethodDescriptorSupplier {
    private final java.lang.String methodName;

    NotificationServiceMethodDescriptorSupplier(java.lang.String methodName) {
      this.methodName = methodName;
    }

    @java.lang.Override
    public com.google.protobuf.Descriptors.MethodDescriptor getMethodDescriptor() {
      return getServiceDescriptor().findMethodByName(methodName);
    }
  }

  private static volatile io.grpc.ServiceDescriptor serviceDescriptor;

  public static io.grpc.ServiceDescriptor getServiceDescriptor() {
    io.grpc.ServiceDescriptor result = serviceDescriptor;
    if (result == null) {
      synchronized (NotificationServiceGrpc.class) {
        result = serviceDescriptor;
        if (result == null) {
          serviceDescriptor = result = io.grpc.ServiceDescriptor.newBuilder(SERVICE_NAME)
              .setSchemaDescriptor(new NotificationServiceFileDescriptorSupplier())
              .addMethod(getListNotificationsMethod())
              .addMethod(getGetUnreadCountMethod())
              .addMethod(getMarkNotificationReadMethod())
              .addMethod(getMarkAllNotificationsReadMethod())
              .addMethod(getListAdminNotificationsMethod())
              .addMethod(getGetAdminUnreadCountMethod())
              .addMethod(getMarkAdminNotificationReadMethod())
              .addMethod(getMarkAllAdminNotificationsReadMethod())
              .addMethod(getCreateWebSocketTicketMethod())
              .addMethod(getStreamNotificationsMethod())
              .build();
        }
      }
    }
    return result;
  }
}
