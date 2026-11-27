package com.ecommerce.identity.user.grpc;

import com.ecommerce.contracts.identity.v1.GetUserRequest;
import com.ecommerce.contracts.identity.v1.GetUserResponse;
import com.ecommerce.contracts.identity.v1.IdentityServiceGrpc.IdentityServiceImplBase;
import com.ecommerce.identity.user.persistence.IdentityUserEntity;
import com.ecommerce.identity.user.persistence.IdentityUserRepository;
import io.grpc.Status;
import io.grpc.StatusRuntimeException;
import io.grpc.stub.StreamObserver;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.stereotype.Service;

@Service
public class IdentityGrpcService extends IdentityServiceImplBase {
    private static final Logger log = LoggerFactory.getLogger(IdentityGrpcService.class);

    private final IdentityUserRepository userRepository;

    public IdentityGrpcService(IdentityUserRepository userRepository) {
        this.userRepository = userRepository;
    }

    @Override
    public void getUser(GetUserRequest request, StreamObserver<GetUserResponse> responseObserver) {
        try {
            UUID userId = requireUserId(request.getUserId());
            IdentityUserEntity user = userRepository.findWithProfileById(userId)
                    .orElseThrow(() -> Status.NOT_FOUND
                            .withDescription("user not found")
                            .asRuntimeException());

            String fullName = user.profile() != null && user.fullName() != null
                    ? user.fullName()
                    : "";
            log.debug("gRPC getUser resolved userId={} traceId={}", userId, MDC.get("trace_id"));
            responseObserver.onNext(GetUserResponse.newBuilder()
                    .setUserId(user.id().toString())
                    .setEmail(user.email())
                    .setFullName(fullName)
                    .build());
            responseObserver.onCompleted();
        } catch (StatusRuntimeException exception) {
            responseObserver.onError(exception);
        } catch (RuntimeException exception) {
            log.warn("gRPC identity getUser failure traceId={}", MDC.get("trace_id"), exception);
            responseObserver.onError(Status.INTERNAL
                    .withDescription("user lookup failed")
                    .asRuntimeException());
        }
    }

    private UUID requireUserId(String rawUserId) {
        try {
            return UUID.fromString(rawUserId);
        } catch (RuntimeException exception) {
            throw Status.INVALID_ARGUMENT
                    .withDescription("user_id must be a UUID")
                    .asRuntimeException();
        }
    }
}
