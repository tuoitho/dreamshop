package com.ecommerce.identity.user.grpc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.ecommerce.contracts.identity.v1.GetUserRequest;
import com.ecommerce.contracts.identity.v1.GetUserResponse;
import com.ecommerce.identity.auth.domain.AccountStatus;
import com.ecommerce.identity.user.persistence.IdentityUserEntity;
import com.ecommerce.identity.user.persistence.IdentityUserRepository;
import io.grpc.Status;
import io.grpc.stub.StreamObserver;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

class IdentityGrpcServiceTest {
    private final IdentityUserRepository userRepository = Mockito.mock(IdentityUserRepository.class);
    private final IdentityGrpcService service = new IdentityGrpcService(userRepository);
    private final UUID userId = UUID.fromString("00000000-0000-0000-0000-000000000051");

    @Test
    void returnsUserEmailAndFullNameWhenFound() {
        IdentityUserEntity user = IdentityUserEntity.create(
                userId,
                "Customer@Example.com",
                "customer@example.com",
                "hash",
                AccountStatus.ACTIVE,
                Instant.now(),
                "Nguyen Van A");
        when(userRepository.findWithProfileById(userId)).thenReturn(Optional.of(user));
        RecordingObserver<GetUserResponse> observer = new RecordingObserver<>();

        service.getUser(GetUserRequest.newBuilder().setUserId(userId.toString()).build(), observer);

        assertThat(observer.error).isNull();
        assertThat(observer.completed).isTrue();
        assertThat(observer.value.getUserId()).isEqualTo(userId.toString());
        assertThat(observer.value.getEmail()).isEqualTo("Customer@Example.com");
        assertThat(observer.value.getFullName()).isEqualTo("Nguyen Van A");
    }

    @Test
    void returnsNotFoundWhenUserDoesNotExist() {
        when(userRepository.findWithProfileById(userId)).thenReturn(Optional.empty());
        RecordingObserver<GetUserResponse> observer = new RecordingObserver<>();

        service.getUser(GetUserRequest.newBuilder().setUserId(userId.toString()).build(), observer);

        assertThat(Status.fromThrowable(observer.error).getCode()).isEqualTo(Status.Code.NOT_FOUND);
    }

    @Test
    void rejectsMalformedUuidWithoutQueryingRepository() {
        RecordingObserver<GetUserResponse> observer = new RecordingObserver<>();

        service.getUser(GetUserRequest.newBuilder().setUserId("not-a-uuid").build(), observer);

        assertThat(Status.fromThrowable(observer.error).getCode()).isEqualTo(Status.Code.INVALID_ARGUMENT);
        verify(userRepository, never()).findWithProfileById(any(UUID.class));
    }

    @Test
    void masksUnexpectedFailuresAsInternalError() {
        when(userRepository.findWithProfileById(userId)).thenThrow(new IllegalStateException("db secret"));
        RecordingObserver<GetUserResponse> observer = new RecordingObserver<>();

        service.getUser(GetUserRequest.newBuilder().setUserId(userId.toString()).build(), observer);

        Status status = Status.fromThrowable(observer.error);
        assertThat(status.getCode()).isEqualTo(Status.Code.INTERNAL);
        assertThat(status.getDescription()).isEqualTo("user lookup failed");
    }

    private static final class RecordingObserver<T> implements StreamObserver<T> {
        private T value;
        private Throwable error;
        private boolean completed;

        @Override
        public void onNext(T value) {
            this.value = value;
        }

        @Override
        public void onError(Throwable throwable) {
            this.error = throwable;
        }

        @Override
        public void onCompleted() {
            this.completed = true;
        }
    }
}
