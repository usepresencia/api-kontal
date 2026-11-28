import { Body, Controller, Get, HttpCode, Post, Put } from '@nestjs/common';
import { AccessibleCompaniesService } from '@/application/auth/accessible-companies.service.js';
import { SessionService } from '@/application/auth/session.service.js';
import { UpdateProfileService } from '@/application/auth/update-profile.service.js';
import type { SessionUser } from '@/domain/auth/session-user.js';
import { InviteeAccess } from '@/infrastructure/auth/invitee-access.decorator.js';
import { CurrentUser } from '@/infrastructure/auth/current-user.decorator.js';
import { profileBodySchema, type ProfileBody } from '@/presentation/auth/profile.schemas.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';

@Controller('auth')
export class AuthController {
    constructor(
        private readonly sessions: SessionService,
        private readonly accessibleCompanies: AccessibleCompaniesService,
        private readonly profiles: UpdateProfileService,
    ) {}

    @InviteeAccess()
    @Post('session')
    @HttpCode(200)
    createSession(@CurrentUser() user: SessionUser) {
        return this.sessions.createSession(user);
    }

    @InviteeAccess()
    @Get('me')
    getMe(@CurrentUser() user: SessionUser) {
        return {
            id: user.userId,
            firebaseUid: user.firebaseUid,
            email: user.email,
            name: user.name,
            avatarUrl: user.avatarUrl,
            phone: user.phone,
            isPlatformUser: user.isPlatformUser,
            platformRole: user.platformRole ?? null,
        };
    }

    @Put('me')
    async updateMe(
        @CurrentUser() user: SessionUser,
        @Body(new ZodValidationPipe(profileBodySchema)) body: ProfileBody,
    ) {
        const updated = await this.profiles.execute(user.userId, body, user.phone);
        return this.getMe({ ...user, name: updated.name, phone: updated.phone });
    }

    @InviteeAccess()
    @Get('tenants')
    getTenants(@CurrentUser() user: SessionUser) {
        return this.accessibleCompanies.list(user);
    }
}
