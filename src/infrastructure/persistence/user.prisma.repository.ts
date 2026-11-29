import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import { UserEntity } from '@/domain/entities/user.entity.js';
import type {
    IUserRepository,
    UserProfileData,
} from '@/domain/repositories/user.repository.interface.js';
import { PrismaService } from '@/infrastructure/persistence/prisma.service.js';
import { isUniqueConstraintError } from '@/utils/prisma.utils.js';

@Injectable()
export class UserPrismaRepository implements IUserRepository {
    constructor(private readonly prisma: PrismaService) {}

    async updateProfile(userId: string, data: UserProfileData): Promise<UserEntity> {
        const row = await this.prisma.user.update({
            where: { id: userId },
            data: { name: data.name, phone: data.phone },
        });
        return UserEntity.fromPersistence(row);
    }

    async findOrCreate(candidate: UserEntity, syncVerifiedEmail = false): Promise<UserEntity> {
        const existing = await this.findByFirebaseUid(candidate.firebaseUid);
        if (existing) return this.synchronizeEmail(existing, candidate, syncVerifiedEmail);
        try {
            const row = await this.prisma.user.create({
                data: {
                    id: candidate.id,
                    firebaseUid: candidate.firebaseUid,
                    email: candidate.email,
                    name: candidate.name,
                    avatarUrl: candidate.avatarUrl,
                    phone: candidate.phone,
                    createdAt: candidate.createdAt,
                },
            });
            return UserEntity.fromPersistence(row);
        } catch (err) {
            if (!isUniqueConstraintError(err)) throw err;
            const raced = await this.findByFirebaseUid(candidate.firebaseUid);
            if (!raced) throw err;
            return this.synchronizeEmail(raced, candidate, syncVerifiedEmail);
        }
    }

    private async synchronizeEmail(
        existing: UserEntity,
        candidate: UserEntity,
        verified: boolean,
    ): Promise<UserEntity> {
        if (!verified || existing.email === candidate.email) return existing;
        try {
            const row = await this.prisma.user.update({
                where: { firebaseUid: candidate.firebaseUid },
                data: { email: candidate.email },
            });
            return UserEntity.fromPersistence(row);
        } catch (error) {
            if (isUniqueConstraintError(error))
                throw new DomainError(
                    ErrorCode.CONFLICT,
                    'Não foi possível sincronizar o e-mail da conta. Entre em contato com o suporte.',
                );
            throw error;
        }
    }

    private async findByFirebaseUid(firebaseUid: string): Promise<UserEntity | null> {
        const row = await this.prisma.user.findUnique({ where: { firebaseUid } });
        return row ? UserEntity.fromPersistence(row) : null;
    }
}
