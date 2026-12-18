import type { Client } from '../db/entities/Client';

export interface AuthContext {
    clientId: string;
    scopes: string[];
    tokenId: string;
}

declare global {
    // eslint-disable-next-line @typescript-eslint/no-namespace
    namespace Express {
        // Аутентифицированный OAuth2-клиент (используется oauth2orize как req.user).
        // eslint-disable-next-line @typescript-eslint/no-empty-interface
        interface User extends Client { }

        interface Request {
            id: string;
            client?: Client;
            auth?: AuthContext;
            // Устанавливается clientAuth; используется token endpoint oauth2orize.
            user?: Client;
        }
    }
}

export { };
