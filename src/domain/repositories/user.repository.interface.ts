import type { UserEntity } from '@/domain/entities/user.entity.js';

export interface UserProfileData {
    name: string;
    phone: string | null;
}

export interface IUserRepository {
    /** Devolve o usuário com o mesmo `firebaseUid` ou cria `candidate`. */
    findOrCreate(candidate: UserEntity, syncVerifiedEmail?: boolean): Promise<UserEntity>;
    /** Atualiza apenas os dados pessoais do usuário autenticado. */
    updateProfile(userId: string, data: UserProfileData): Promise<UserEntity>;
}
