import type { SessionWithUser } from "../services/sessions";

declare module "fastify" {
  interface FastifyRequest {
    playerSession?: SessionWithUser;
    admin?: {
      username: string;
      role: "admin";
      jti: string;
    };
  }

  interface FastifyJWT {
    payload: {
      sub: string;
      username: string;
      role: "admin";
      jti: string;
    };
    user: {
      sub: string;
      username: string;
      role: "admin";
      jti: string;
    };
  }
}
