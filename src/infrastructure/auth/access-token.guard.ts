import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { isPublicRoute } from '@/infrastructure/auth/is-public-route.js';

/** Exige o access token do auth em toda rota que não seja `@Public()`. */
@Injectable()
export class AccessTokenGuard extends AuthGuard('access-token') {
    constructor(private readonly reflector: Reflector) {
        super();
    }

    canActivate(context: ExecutionContext) {
        if (isPublicRoute(this.reflector, context)) return true;
        return super.canActivate(context);
    }
}
