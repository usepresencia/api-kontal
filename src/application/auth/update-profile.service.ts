import { Inject, Injectable } from '@nestjs/common';
import type {
    IUserRepository,
    UserProfileData,
} from '@/domain/repositories/user.repository.interface.js';
import { USER_REPOSITORY } from '@/infrastructure/persistence/persistence.tokens.js';

@Injectable()
export class UpdateProfileService {
    constructor(@Inject(USER_REPOSITORY) private readonly users: IUserRepository) {}

    /** O identificador vem da sessão autenticada, nunca do corpo da requisição. */
    execute(userId: string, data: UserProfileData) {
        return this.users.updateProfile(userId, data);
    }
}
