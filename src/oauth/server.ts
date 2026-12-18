import oauth2orize, { ExchangeDoneFunction, TokenError } from 'oauth2orize';
import type { Client } from '../db/entities/Client';
import { clientService } from '../services/clientService';
import { tokenService } from '../services/tokenService';
import { logger } from '../logger';

export const oauthServer = oauth2orize.createServer();

// Token endpoint полагается на то, что клиент аутентифицирован и прикреплён к req.user middleware `clientAuth`; serialize/deserialize используются 
// authorization-потоками (оставлены для полноты).
oauthServer.serializeClient((client, done) => done(null, (client as Client).clientId));

oauthServer.deserializeClient(async (id: string, done) => {
    try {
        const client = await clientService.findByClientId(id);
        done(null, client);
    } catch (err) {
        done(err as Error);
    }
});

oauthServer.exchange(
    oauth2orize.exchange.clientCredentials(
        async (client: Client, scope: string[], done: ExchangeDoneFunction) => {
            try {
                // Проверяем, что клиенту разрешён именно этот grant (RFC 6749 §5.2).
                const grants = client.grants ?? [];
                if (!grants.includes('client_credentials')) {
                    done(
                        new TokenError(
                            'Клиенту не разрешён grant client_credentials',
                            'unauthorized_client',
                        ),
                    );
                    return;
                }

                const allowed = client.scopes ?? [];
                const requested = Array.isArray(scope) ? scope : [];
                const invalid = requested.filter((s) => !allowed.includes(s));
                if (invalid.length > 0) {
                    done(new TokenError(`Недопустимый scope: ${invalid.join(', ')}`, 'invalid_scope'));
                    return;
                }

                const effectiveScopes = requested.length > 0 ? requested : allowed;
                const result = await tokenService.issueForClientCredentials(client, effectiveScopes);
                done(null, result.accessToken, undefined, {
                    expires_in: result.accessTokenExpiresIn,
                    scope: result.scope,
                });
            } catch (err) {
                logger.error({ err, clientId: client?.clientId }, 'обмен по client_credentials не удался');
                done(err as Error);
            }
        },
    ),
);
