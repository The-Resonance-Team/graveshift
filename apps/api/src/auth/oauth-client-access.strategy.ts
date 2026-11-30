import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';

import { authConfig } from './auth.config';
import { IDENTITY_REPO, type IdentityRepo } from '../identity/identity.types';
import type { AuthConfig, Principal } from './auth.types';
import { verifyOAuthPrincipal, type OAuthPayload } from './oauth-principal';
import { CONFIG_EXPORT_SCOPE } from './scopes';

/**
 * Validates the OAuth 2.1 client-credentials bearer token for the one config endpoint.
 * It requires the exact scope of that endpoint before a handler reads any config value.
 */
@Injectable()
export class OAuthClientAccessStrategy extends PassportStrategy(Strategy, 'oauth-client-access') {
  constructor(
    @Inject(authConfig.KEY) private readonly config: AuthConfig,
    @Inject(IDENTITY_REPO) private readonly identity: IdentityRepo,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: config.jwtSecret,
      issuer: config.jwtIssuer,
      audience: config.jwtAudience,
      algorithms: ['HS256'],
    });
  }

  async validate(payload: OAuthPayload): Promise<Principal> {
    const principal = await verifyOAuthPrincipal(payload, this.config, this.identity);
    if (!principal.scopes.includes(CONFIG_EXPORT_SCOPE)) throw new ForbiddenException();
    return principal;
  }
}
