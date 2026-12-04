import type { PlatformAccessEntity } from '@/domain/entities/platform-access.entity.js';

export interface IPlatformAccessRepository {
    findByUserId(userId: string): Promise<PlatformAccessEntity | null>;
    /** Grava o acesso, criando ou trocando o papel. */
    save(access: PlatformAccessEntity): Promise<void>;
    /** Remove o acesso; sem acesso gravado, não faz nada. */
    deleteByUserId(userId: string): Promise<void>;
}
