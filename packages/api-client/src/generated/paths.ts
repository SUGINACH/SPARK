/**
 * Generated from openapi.json by openapi-typescript (B-09). Do not edit: run
 * UPDATE_OPENAPI=1 pnpm --filter @spark/api exec vitest run test/openapi-client.test.ts
 */
export interface paths {
    "/v1/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The signed-in user, company and roles */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Me"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/config": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** How the web app signs in: through the identity provider, or with a dev token */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /** @constant */
                            mode: "dev";
                        } | {
                            /** @constant */
                            mode: "oidc";
                            authorizationEndpoint: string;
                            endSessionEndpoint: null | string;
                            clientId: string;
                            scope: string;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/token": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Exchange the provider's code (with the PKCE verifier) for an ID token */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        code: string;
                        codeVerifier: string;
                        /** Format: uri */
                        redirectUri: string;
                        nonce: string;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["SignedIn"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/refresh": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** A new ID token from the refresh token, before the current one expires */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        refreshToken: string;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["SignedIn"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/customers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List and search customers */
        get: {
            parameters: {
                query?: {
                    q?: string;
                    limit?: number;
                    offset?: number;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items: components["schemas"]["CustomerDto"][];
                            limit: number;
                            offset: number;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        /** Create a customer */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @enum {string} */
                        kind: "individual" | "business" | "nonProfit";
                        name: string;
                        taxId?: string | null;
                        phone?: string | null;
                        email?: string | null;
                        address?: string | null;
                        locality?: string | null;
                        vatReclaim: boolean;
                        notes?: string | null;
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["CustomerDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/customers/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a customer with contacts and sites */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["CustomerDetail"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        /** Delete a customer (soft delete) */
        delete: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                204: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        options?: never;
        head?: never;
        /** Update a customer */
        patch: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @enum {string} */
                        kind?: "individual" | "business" | "nonProfit";
                        name?: string;
                        taxId?: string | null;
                        phone?: string | null;
                        email?: string | null;
                        address?: string | null;
                        locality?: string | null;
                        vatReclaim?: boolean;
                        notes?: string | null;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["CustomerDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        trace?: never;
    };
    "/v1/customers/{id}/contacts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Add a contact person */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        name: string;
                        role?: string | null;
                        phone?: string | null;
                        email?: string | null;
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["ContactDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/customers/{id}/sites": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Add a site (installation address) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        name: string;
                        address?: string | null;
                        locality?: string | null;
                        lat?: number | null;
                        lon?: number | null;
                        roofAreaM2?: number | null;
                        pvTiltDeg?: number | null;
                        pvAzimuthDeg?: number | null;
                        connectionAmps?: number | null;
                        connectionPhases?: (1 | 3) | null;
                        /** @default 0 */
                        existingKwp?: number;
                        tariffPlan?: {
                            [key: string]: unknown;
                        } | null;
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["SiteDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/sites/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Update a site */
        patch: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        name?: string;
                        address?: string | null;
                        locality?: string | null;
                        lat?: number | null;
                        lon?: number | null;
                        roofAreaM2?: number | null;
                        pvTiltDeg?: number | null;
                        pvAzimuthDeg?: number | null;
                        connectionAmps?: number | null;
                        connectionPhases?: (1 | 3) | null;
                        /** @default 0 */
                        existingKwp?: number;
                        tariffPlan?: {
                            [key: string]: unknown;
                        } | null;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["SiteDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        trace?: never;
    };
    "/v1/projects": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List projects (pipeline) */
        get: {
            parameters: {
                query?: {
                    q?: string;
                    limit?: number;
                    offset?: number;
                    stage?: "lead" | "survey" | "analysis" | "design" | "proposal" | "negotiation" | "won" | "lost" | "installation" | "operation";
                    customerId?: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items: components["schemas"]["ProjectDto"][];
                            limit: number;
                            offset: number;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        /** Create a project */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** Format: uuid */
                        customerId: string;
                        siteId?: string | null;
                        title: string;
                        ownerUserId?: string | null;
                        expectedValueIls?: number | null;
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["ProjectDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a project with its activities */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["ProjectDetail"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Update a project */
        patch: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        siteId?: string | null;
                        title?: string;
                        ownerUserId?: string | null;
                        expectedValueIls?: number | null;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["ProjectDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        trace?: never;
    };
    "/v1/projects/{id}/stage": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Move a project to another stage */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @enum {string} */
                        stage: "lead" | "survey" | "analysis" | "design" | "proposal" | "negotiation" | "won" | "lost" | "installation" | "operation";
                        note?: string;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["ProjectDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{id}/activities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Add a note, call, meeting or task */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @enum {string} */
                        kind: "note" | "call" | "meeting" | "task";
                        text: string;
                        dueAt?: string | null;
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["ActivityDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/activities/{id}/done": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Mark a task as done */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["ActivityDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/audit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Read the audit log */
        get: {
            parameters: {
                query?: {
                    entity?: string;
                    entityId?: string;
                    limit?: number;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items: components["schemas"]["AuditEntry"][];
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/regulation/packs/IL": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The Israel regulation pack (values, validity, sources, confidence) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            $comment?: string;
                            /** @constant */
                            schemaVersion: 1;
                            id: string;
                            /** @description The platform pack's version; with +t and a hash of the company's own values when it has any */
                            version: string;
                            asOf: string;
                            currency: string;
                            timezone: string;
                            sources: {
                                [key: string]: {
                                    title: string;
                                    /** Format: uri */
                                    url?: string;
                                    /** @enum {string} */
                                    kind: "official" | "official-consultation" | "secondary" | "press" | "sponsored" | "internal";
                                    note?: string;
                                };
                            };
                            vat: {
                                validFrom: string;
                                validTo: string | null;
                                sources: string[];
                                /** @enum {string} */
                                confidence: "high" | "medium" | "low" | "unverified" | "tenant";
                                note?: string;
                                /** @enum {string} */
                                status?: "inForce" | "proposed";
                                /** @enum {string} */
                                keyedBy?: "consumptionDate" | "connectionRequestDate" | "taxYear" | "transactionDate";
                                value: {
                                    rate: number;
                                };
                            }[];
                            retail: {
                                touApplicability: {
                                    value: {
                                        mandatoryFor: string[];
                                        annualKwhThreshold: number;
                                        lowVoltageMinConnectionAmps: number;
                                        voluntaryForOthers: boolean;
                                    };
                                    sources: string[];
                                    /** @enum {string} */
                                    confidence: "high" | "medium" | "low" | "unverified" | "tenant";
                                    note?: string;
                                };
                                touCalendar: {
                                    validFrom: string;
                                    validTo: string | null;
                                    sources: string[];
                                    /** @enum {string} */
                                    confidence: "high" | "medium" | "low" | "unverified" | "tenant";
                                    note?: string;
                                    /** @enum {string} */
                                    status?: "inForce" | "proposed";
                                    /** @enum {string} */
                                    keyedBy?: "consumptionDate" | "connectionRequestDate" | "taxYear" | "transactionDate";
                                    value: {
                                        seasons: {
                                            /** @enum {string} */
                                            id: "winter" | "transition" | "summer";
                                            months: number[];
                                            peakWindows: {
                                                weekday: [
                                                    number,
                                                    number
                                                ][];
                                                friday: [
                                                    number,
                                                    number
                                                ][];
                                                restDay: [
                                                    number,
                                                    number
                                                ][];
                                            };
                                        }[];
                                        weekdayDays: number[];
                                        fridayDays: number[];
                                        restDayDays: number[];
                                    };
                                }[];
                                touHolidayDefinition: {
                                    validFrom: string;
                                    validTo: string | null;
                                    sources: string[];
                                    /** @enum {string} */
                                    confidence: "high" | "medium" | "low" | "unverified" | "tenant";
                                    note?: string;
                                    /** @enum {string} */
                                    status?: "inForce" | "proposed";
                                    /** @enum {string} */
                                    keyedBy?: "consumptionDate" | "connectionRequestDate" | "taxYear" | "transactionDate";
                                    value: {
                                        /** @enum {string} */
                                        restDayHolidays: "yomTov" | "yomTovAndIndependenceDay" | "none";
                                        /** @enum {string} */
                                        holidayEveAs: "weekday" | "friday";
                                    };
                                }[];
                                touPrices: {
                                    [key: string]: {
                                        validFrom: string;
                                        validTo: string | null;
                                        sources: string[];
                                        /** @enum {string} */
                                        confidence: "high" | "medium" | "low" | "unverified" | "tenant";
                                        note?: string;
                                        /** @enum {string} */
                                        status?: "inForce" | "proposed";
                                        /** @enum {string} */
                                        keyedBy?: "consumptionDate" | "connectionRequestDate" | "taxYear" | "transactionDate";
                                        value: {
                                            /** @constant */
                                            unit: "agorot/kWh excl. VAT";
                                            winter: {
                                                peak: number;
                                                offPeak: number;
                                            };
                                            transition: {
                                                peak: number;
                                                offPeak: number;
                                            };
                                            summer: {
                                                peak: number;
                                                offPeak: number;
                                            };
                                        };
                                    }[];
                                };
                                flatTariff: {
                                    [key: string]: {
                                        validFrom: string;
                                        validTo: string | null;
                                        sources: string[];
                                        /** @enum {string} */
                                        confidence: "high" | "medium" | "low" | "unverified" | "tenant";
                                        note?: string;
                                        /** @enum {string} */
                                        status?: "inForce" | "proposed";
                                        /** @enum {string} */
                                        keyedBy?: "consumptionDate" | "connectionRequestDate" | "taxYear" | "transactionDate";
                                        value: {
                                            /** @constant */
                                            unit: "agorot/kWh excl. VAT";
                                            price: number;
                                        };
                                    }[];
                                };
                            };
                            generation: {
                                fitStaircase: {
                                    validFrom: string;
                                    validTo: string | null;
                                    sources: string[];
                                    /** @enum {string} */
                                    confidence: "high" | "medium" | "low" | "unverified" | "tenant";
                                    note?: string;
                                    /** @enum {string} */
                                    status?: "inForce" | "proposed";
                                    /** @enum {string} */
                                    keyedBy?: "consumptionDate" | "connectionRequestDate" | "taxYear" | "transactionDate";
                                    value: {
                                        /** @constant */
                                        unit: "agorot/kWh";
                                        termYears: number;
                                        maxKw: number;
                                        tiers: {
                                            fromKw: number;
                                            toKw: number;
                                            rate: number;
                                        }[];
                                    };
                                }[];
                                fitTracks: {
                                    validFrom: string;
                                    validTo: string | null;
                                    sources: string[];
                                    /** @enum {string} */
                                    confidence: "high" | "medium" | "low" | "unverified" | "tenant";
                                    note?: string;
                                    /** @enum {string} */
                                    status?: "inForce" | "proposed";
                                    /** @enum {string} */
                                    keyedBy?: "consumptionDate" | "connectionRequestDate" | "taxYear" | "transactionDate";
                                    value: {
                                        /** @constant */
                                        unit: "agorot/kWh";
                                        phases: {
                                            fromYear: number;
                                            toYear: number;
                                            rate: number | null;
                                        }[];
                                    } | {
                                        /** @constant */
                                        unit: "agorot/kWh";
                                        baseRate: number | null;
                                        /** @constant */
                                        index: "CPI";
                                    };
                                    id: string;
                                }[];
                                urbanPremium: {
                                    validFrom: string;
                                    validTo: string | null;
                                    sources: string[];
                                    /** @enum {string} */
                                    confidence: "high" | "medium" | "low" | "unverified" | "tenant";
                                    note?: string;
                                    /** @enum {string} */
                                    status?: "inForce" | "proposed";
                                    /** @enum {string} */
                                    keyedBy?: "consumptionDate" | "connectionRequestDate" | "taxYear" | "transactionDate";
                                    value: {
                                        /** @constant */
                                        unit: "agorot/kWh";
                                        rate: number;
                                        /** @constant */
                                        appliesTo: "exportedEnergy";
                                        paymentEndDate: string;
                                        eligibility: string;
                                    };
                                }[];
                                complementaryStorageTariff: {
                                    validFrom: string;
                                    validTo: string | null;
                                    sources: string[];
                                    /** @enum {string} */
                                    confidence: "high" | "medium" | "low" | "unverified" | "tenant";
                                    note?: string;
                                    /** @enum {string} */
                                    status?: "inForce" | "proposed";
                                    /** @enum {string} */
                                    keyedBy?: "consumptionDate" | "connectionRequestDate" | "taxYear" | "transactionDate";
                                    value: {
                                        mechanism: string;
                                        /** @constant */
                                        reducedTariffRule: "generationComponentMinus";
                                        reductionUpTo300Kw: number;
                                        reductionAbove300Kw: number;
                                        reportedFixedRates?: {
                                            /** @constant */
                                            unit: "agorot/kWh";
                                            upTo300Kw: number;
                                            from300To630Kw: number;
                                        };
                                    };
                                }[];
                                meteringModel: {
                                    validFrom: string;
                                    validTo: string | null;
                                    sources: string[];
                                    /** @enum {string} */
                                    confidence: "high" | "medium" | "low" | "unverified" | "tenant";
                                    note?: string;
                                    /** @enum {string} */
                                    status?: "inForce" | "proposed";
                                    /** @enum {string} */
                                    keyedBy?: "consumptionDate" | "connectionRequestDate" | "taxYear" | "transactionDate";
                                    value: {
                                        /** @enum {string} */
                                        default: "fullSale" | "selfConsumptionSurplus" | "zeroExport";
                                        options: ("fullSale" | "selfConsumptionSurplus" | "zeroExport")[];
                                    };
                                }[];
                            };
                            tax: {
                                individual: {
                                    validFrom: string;
                                    validTo: string | null;
                                    sources: string[];
                                    /** @enum {string} */
                                    confidence: "high" | "medium" | "low" | "unverified" | "tenant";
                                    note?: string;
                                    /** @enum {string} */
                                    status?: "inForce" | "proposed";
                                    /** @enum {string} */
                                    keyedBy?: "consumptionDate" | "connectionRequestDate" | "taxYear" | "transactionDate";
                                    value: {
                                        /** @constant */
                                        currency: "ILS";
                                        exemption: {
                                            ceiling: number;
                                            /** @enum {string} */
                                            phaseOut: "none" | "oneForOneAboveCeilingUntilZeroAtTwiceCeiling";
                                            /** @constant */
                                            base: "electricitySalesIncome";
                                        };
                                        flatTrack: {
                                            rate: number;
                                            /** @constant */
                                            base: "grossElectricitySales";
                                            cap: number;
                                            /** @constant */
                                            aboveCap: "marginal";
                                        };
                                    };
                                }[];
                                corporate: {
                                    validFrom: string;
                                    validTo: string | null;
                                    sources: string[];
                                    /** @enum {string} */
                                    confidence: "high" | "medium" | "low" | "unverified" | "tenant";
                                    note?: string;
                                    /** @enum {string} */
                                    status?: "inForce" | "proposed";
                                    /** @enum {string} */
                                    keyedBy?: "consumptionDate" | "connectionRequestDate" | "taxYear" | "transactionDate";
                                    value: {
                                        rate: number;
                                        depreciation: {
                                            /** @constant */
                                            method: "straightLine";
                                            ratePerYear: number;
                                            years: number;
                                        };
                                    };
                                }[];
                                nonProfit: {
                                    validFrom: string;
                                    validTo: string | null;
                                    sources: string[];
                                    /** @enum {string} */
                                    confidence: "high" | "medium" | "low" | "unverified" | "tenant";
                                    note?: string;
                                    /** @enum {string} */
                                    status?: "inForce" | "proposed";
                                    /** @enum {string} */
                                    keyedBy?: "consumptionDate" | "connectionRequestDate" | "taxYear" | "transactionDate";
                                    value: {
                                        incomeTax: number | null;
                                        vatReclaim: boolean;
                                    };
                                }[];
                            };
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/regulation/overrides": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Replace the company's own regulation values (each checked against the pack; they win for their dates) */
        put: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @default [] */
                        overrides?: {
                            family: string;
                            /** Format: date */
                            validFrom: string;
                            validTo: string | null;
                            value: unknown;
                            note: string;
                            source?: string;
                        }[];
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            overrides: {
                                family: string;
                                validFrom: string;
                                validTo: null | string;
                                value: unknown;
                                note: string;
                                source?: string;
                            }[];
                            version: string;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/regulation/tou-day": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Time-of-use classification of one local day (season, day type, peak hours, special days) */
        get: {
            parameters: {
                query?: {
                    date?: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["TouDay"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/regulation/localities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Find localities by name or address */
        get: {
            parameters: {
                query?: {
                    q?: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items: {
                                name: string;
                                lat: number;
                                lon: number;
                            }[];
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/analysis/meter-file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Analyse an IEC meter file, CSV or Excel (quality, aggregates, peak days, exception days, year over year) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        csv?: string;
                        xlsx?: string;
                        /** @enum {string} */
                        decimalFormat?: "dot" | "comma";
                        /** @enum {string} */
                        productionWithoutExport?: "assumeAllExported" | "assumeAllSelfConsumed";
                        meterRoles?: {
                            [key: string]: "consumption" | "production" | "bidirectional" | "ignore";
                        };
                        /** @enum {string} */
                        partialHours?: "missing" | "scale";
                        tariffPlan?: {
                            /** @constant */
                            kind: "flat";
                            /** @default residential */
                            segment?: string;
                            priceAgorot?: number;
                        } | {
                            /** @constant */
                            kind: "tou";
                            /** @default LV */
                            voltage?: string;
                        } | {
                            /** @constant */
                            kind: "supplier";
                            /** @enum {string} */
                            base: "flat" | "tou";
                            /** @default residential */
                            segment?: string;
                            /** @default LV */
                            voltage?: string;
                            discount: number;
                            /** @default [] */
                            windows?: {
                                days: number[];
                                fromHour: number;
                                toHour: number;
                                discount: number;
                            }[];
                        };
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["MeterFileAnalysis"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/estimate/quick": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Quick estimate (same formulas as the offline client) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        annualKwh?: number;
                        bill?: {
                            monthlyIlsInclVat: number;
                            vatRate: number;
                            avgPriceIlsExclVat: number;
                        };
                        roofAreaM2: number;
                        m2PerKwp: number;
                        yieldKwhPerKwp: number;
                        maxKwp: number;
                        /** @enum {string} */
                        metering: "fullSale" | "selfConsumptionSurplus";
                        feedInAgorot?: number;
                        staircase?: {
                            tiers: {
                                fromKw: number;
                                toKw: number;
                                rate: number;
                            }[];
                            maxKw: number;
                            /** @default 0 */
                            existingKwp?: number;
                        };
                        /** @default 0.3 */
                        selfConsumptionShare?: number;
                        /** @default 0 */
                        retailPriceIlsExclVat?: number;
                        costPerKwpExclVat: number;
                        vatRate: number;
                        customerReclaimsVat: boolean;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["QuickEstimate"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/design/evaluate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Evaluate one design over its lifetime (hourly simulation per year, cash flow, tax, metrics) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        location: {
                            lat: number;
                            lon: number;
                        };
                        load: {
                            startHour: number;
                            values: number[];
                        };
                        pv: {
                            annualKwhPerKwp: number;
                            /** @default 1 */
                            shapeExponent?: number;
                            monthlyFactors?: number[];
                        };
                        /** @default 0 */
                        existingKwp?: number;
                        system: {
                            kwp: number;
                            battery: {
                                nominalKwh: number;
                                depthOfDischarge: number;
                                chargeEfficiency: number;
                                dischargeEfficiency: number;
                                cRate: number;
                                inverterKw: number;
                            } | null;
                        };
                        tariffPlan: {
                            /** @constant */
                            kind: "flat";
                            /** @default residential */
                            segment?: string;
                            priceAgorot?: number;
                        } | {
                            /** @constant */
                            kind: "tou";
                            /** @default LV */
                            voltage?: string;
                        } | {
                            /** @constant */
                            kind: "supplier";
                            /** @enum {string} */
                            base: "flat" | "tou";
                            /** @default residential */
                            segment?: string;
                            /** @default LV */
                            voltage?: string;
                            discount: number;
                            /** @default [] */
                            windows?: {
                                days: number[];
                                fromHour: number;
                                toHour: number;
                                discount: number;
                            }[];
                        };
                        /** @enum {string} */
                        metering?: "fullSale" | "selfConsumptionSurplus" | "zeroExport";
                        /** @default {} */
                        policy?: {
                            selfConsumption?: boolean;
                            touArbitrage?: boolean;
                            arbitrageMarginIls?: number;
                            holyReserve?: boolean;
                            pvCountsInWindow?: boolean;
                            preChargeHours?: number;
                            dischargeOnlyAtPeak?: boolean;
                        };
                        holy?: {
                            enabled: boolean;
                            /** @default -20 */
                            entryOffsetMinutes?: number;
                            /** @default 40 */
                            exitOffsetMinutes?: number;
                        };
                        /** Format: date */
                        connectionRequestDate: string;
                        fit: {
                            /** @enum {string} */
                            track: "staircase" | "accelerated" | "custom";
                            customAgorot?: number;
                            acceleratedLaterAgorot?: number;
                        };
                        urbanPremium: {
                            eligible: boolean;
                            allowProposed?: boolean;
                        };
                        degradation: {
                            pvAnnual: number;
                            pvFirstYear?: number;
                            batteryAnnual: number;
                        };
                        finance: {
                            horizonYears: number;
                            firstYear: number;
                            customer: {
                                /** @enum {string} */
                                kind: "individual" | "business" | "nonProfit";
                                vatReclaim: boolean;
                                /** @default 0.35 */
                                marginalTaxRate?: number;
                            };
                            capexExVat: {
                                pv: number;
                                storage: number;
                                other: number;
                            };
                            opex: {
                                pvPerKwp: number;
                                storagePerKwh: number;
                                fixed: number;
                                insurance: number;
                            };
                            replacements: {
                                year: number;
                                costExVat: number;
                                label: string;
                            }[];
                            escalation: {
                                cpi: number;
                                retail: number;
                            };
                            /** @default 0 */
                            generatorCostPerKwhExVat?: number;
                            loan: {
                                fraction: number;
                                rate: number;
                                years: number;
                            } | null;
                            discountRate: number;
                            /** @default 0.05 */
                            financeRate?: number;
                            /** @default 0.03 */
                            reinvestRate?: number;
                            batteryReplacementYears?: number[];
                            tax?: {
                                lossCarryForward?: boolean;
                                /** @enum {string} */
                                replacementTax?: "expense" | "none";
                                nonProfitIncomeTaxRate?: number | null;
                            };
                        };
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["EvaluationDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/settings/company": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Company assumptions (production, storage, finance, proposals) with defaults filled in */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            production: {
                                yieldKwhPerKwp: number;
                                shapeExponent: number;
                                pvDegradationAnnual: number;
                                m2PerKwp: number;
                                systemLosses: number;
                                noctC: number;
                                tempCoeffPerC: number;
                                albedo: number;
                                defaultTiltDeg: number;
                                defaultAzimuthDeg: number;
                            };
                            battery: {
                                depthOfDischarge: number;
                                chargeEfficiency: number;
                                dischargeEfficiency: number;
                                cRate: number;
                                degradationAnnual: number;
                            };
                            finance: {
                                horizonYears: number;
                                discountRate: number;
                                cpiEscalation: number;
                                retailEscalation: number;
                                opexPvPerKwp: number;
                                opexStoragePerKwh: number;
                                opexFixed: number;
                                insurance: number;
                                inverterReplacementYear: number;
                                inverterReplacementShare: number;
                                batteryReplacementYear: number;
                                batteryReplacementShare: number;
                            };
                            defaultLocation: {
                                lat: number;
                                lon: number;
                            };
                            privacy: {
                                loadProfileMonths: null | number;
                            };
                            holy: {
                                entryOffsetMinutes: number;
                                exitOffsetMinutes: number;
                                backupMargin: number;
                            };
                            proposals: {
                                validityDays: number;
                                discountApprovalThreshold: number;
                                defaultTemplateId: string;
                                /** @enum {unknown} */
                                signatureOtp: "email" | "off";
                            };
                            profile: {
                                legalName?: null | string;
                                businessId?: null | string;
                                address?: null | string;
                                phone?: null | string;
                                email?: null | string;
                                website?: null | string;
                                accessibilityContact?: null | string;
                                accessibilityPhone?: null | string;
                                accessibilityEmail?: null | string;
                            };
                            branding: {
                                accent: string;
                                logoDataUrl?: null | string;
                            };
                            regulationOverrides: {
                                family: string;
                                validFrom: string;
                                validTo: null | string;
                                value: unknown;
                                note: string;
                                source?: string;
                            }[];
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        /** Replace the company assumptions */
        put: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @default {} */
                        production?: {
                            /** @default 1600 */
                            yieldKwhPerKwp?: number;
                            /** @default 1 */
                            shapeExponent?: number;
                            /** @default 0.0025 */
                            pvDegradationAnnual?: number;
                            /** @default 5.5 */
                            m2PerKwp?: number;
                            /** @default 0.14 */
                            systemLosses?: number;
                            /** @default 45 */
                            noctC?: number;
                            /** @default -0.0035 */
                            tempCoeffPerC?: number;
                            /** @default 0.2 */
                            albedo?: number;
                            /** @default 20 */
                            defaultTiltDeg?: number;
                            /** @default 180 */
                            defaultAzimuthDeg?: number;
                        };
                        /** @default {} */
                        battery?: {
                            /** @default 0.95 */
                            depthOfDischarge?: number;
                            /** @default 0.93 */
                            chargeEfficiency?: number;
                            /** @default 0.94 */
                            dischargeEfficiency?: number;
                            /** @default 0.2 */
                            cRate?: number;
                            /** @default 0.022 */
                            degradationAnnual?: number;
                        };
                        /** @default {} */
                        finance?: {
                            /** @default 25 */
                            horizonYears?: number;
                            /** @default 0.035 */
                            discountRate?: number;
                            /** @default 0 */
                            cpiEscalation?: number;
                            /** @default 0 */
                            retailEscalation?: number;
                            /** @default 0 */
                            opexPvPerKwp?: number;
                            /** @default 0 */
                            opexStoragePerKwh?: number;
                            /** @default 0 */
                            opexFixed?: number;
                            /** @default 0 */
                            insurance?: number;
                            /** @default 14 */
                            inverterReplacementYear?: number;
                            /** @default 0.15 */
                            inverterReplacementShare?: number;
                            /** @default 15 */
                            batteryReplacementYear?: number;
                            /** @default 0.6 */
                            batteryReplacementShare?: number;
                        };
                        /** @default {} */
                        defaultLocation?: {
                            /** @default 32.0853 */
                            lat?: number;
                            /** @default 34.7818 */
                            lon?: number;
                        };
                        /** @default {} */
                        privacy?: {
                            /** @default null */
                            loadProfileMonths?: number | null;
                        };
                        /** @default {} */
                        holy?: {
                            /** @default -20 */
                            entryOffsetMinutes?: number;
                            /** @default 40 */
                            exitOffsetMinutes?: number;
                            /** @default 0.1 */
                            backupMargin?: number;
                        };
                        /** @default {} */
                        proposals?: {
                            /** @default 30 */
                            validityDays?: number;
                            /** @default 0 */
                            discountApprovalThreshold?: number;
                            /** @default standard */
                            defaultTemplateId?: string;
                            /**
                             * @default off
                             * @enum {string}
                             */
                            signatureOtp?: "off" | "email";
                        };
                        /** @default {} */
                        profile?: {
                            legalName?: string | null;
                            businessId?: string | null;
                            address?: string | null;
                            phone?: string | null;
                            email?: string | null;
                            website?: string | null;
                            accessibilityContact?: string | null;
                            accessibilityPhone?: string | null;
                            accessibilityEmail?: string | null;
                        };
                        /** @default {} */
                        branding?: {
                            /** @default #14243a */
                            accent?: string;
                            logoDataUrl?: string | null;
                        };
                        /** @default [] */
                        regulationOverrides?: {
                            family: string;
                            /** Format: date */
                            validFrom: string;
                            validTo: string | null;
                            value: unknown;
                            note: string;
                            source?: string;
                        }[];
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            production: {
                                yieldKwhPerKwp: number;
                                shapeExponent: number;
                                pvDegradationAnnual: number;
                                m2PerKwp: number;
                                systemLosses: number;
                                noctC: number;
                                tempCoeffPerC: number;
                                albedo: number;
                                defaultTiltDeg: number;
                                defaultAzimuthDeg: number;
                            };
                            battery: {
                                depthOfDischarge: number;
                                chargeEfficiency: number;
                                dischargeEfficiency: number;
                                cRate: number;
                                degradationAnnual: number;
                            };
                            finance: {
                                horizonYears: number;
                                discountRate: number;
                                cpiEscalation: number;
                                retailEscalation: number;
                                opexPvPerKwp: number;
                                opexStoragePerKwh: number;
                                opexFixed: number;
                                insurance: number;
                                inverterReplacementYear: number;
                                inverterReplacementShare: number;
                                batteryReplacementYear: number;
                                batteryReplacementShare: number;
                            };
                            defaultLocation: {
                                lat: number;
                                lon: number;
                            };
                            privacy: {
                                loadProfileMonths: null | number;
                            };
                            holy: {
                                entryOffsetMinutes: number;
                                exitOffsetMinutes: number;
                                backupMargin: number;
                            };
                            proposals: {
                                validityDays: number;
                                discountApprovalThreshold: number;
                                defaultTemplateId: string;
                                /** @enum {unknown} */
                                signatureOtp: "email" | "off";
                            };
                            profile: {
                                legalName?: null | string;
                                businessId?: null | string;
                                address?: null | string;
                                phone?: null | string;
                                email?: null | string;
                                website?: null | string;
                                accessibilityContact?: null | string;
                                accessibilityPhone?: null | string;
                                accessibilityEmail?: null | string;
                            };
                            branding: {
                                accent: string;
                                logoDataUrl?: null | string;
                            };
                            regulationOverrides: {
                                family: string;
                                validFrom: string;
                                validTo: null | string;
                                value: unknown;
                                note: string;
                                source?: string;
                            }[];
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{id}/designs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Designs of a project, newest first (summaries only) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items: components["schemas"]["DesignDto"][];
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        /** Create and evaluate a design (typical profile for the property type; an estimate) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        name: string;
                        load: {
                            /** @constant */
                            kind: "annual";
                            annualKwh: number;
                            /** @enum {string} */
                            propertyType: "private_home" | "office" | "school" | "academic" | "yeshiva_dormitory" | "synagogue" | "hotel" | "guest_units" | "retail" | "industrial_day";
                        } | {
                            /** @constant */
                            kind: "meter";
                            /** Format: uuid */
                            profileId: string;
                            /** @enum {string} */
                            propertyType: "private_home" | "office" | "school" | "academic" | "yeshiva_dormitory" | "synagogue" | "hotel" | "guest_units" | "retail" | "industrial_day";
                        } | {
                            /** @constant */
                            kind: "estimate";
                            /** Format: uuid */
                            estimateId: string;
                        };
                        /** Format: uuid */
                        weatherFileId?: string;
                        system: {
                            kwp: number;
                            /** @default 0 */
                            batteryKwh?: number;
                            batteryInverterKw?: number;
                        };
                        /** @enum {string} */
                        metering: "fullSale" | "selfConsumptionSurplus" | "zeroExport";
                        /**
                         * @default staircase
                         * @enum {string}
                         */
                        fitTrack?: "staircase" | "accelerated";
                        /** @default false */
                        urbanPremium?: boolean;
                        /** @default false */
                        holyBackup?: boolean;
                        /** Format: date */
                        connectionRequestDate?: string;
                        firstYear?: number;
                        capexExVat?: {
                            pv: number;
                            /** @default 0 */
                            storage?: number;
                            /** @default 0 */
                            other?: number;
                        };
                        /** @default null */
                        loan?: {
                            fraction: number;
                            rate: number;
                            years: number;
                        } | null;
                        bom?: {
                            priceListId?: string | null;
                            lines: ({
                                /** @constant */
                                kind: "item";
                                /** Format: uuid */
                                itemId: string;
                                quantity?: number;
                                /** @default 0 */
                                discountPct?: number;
                            } | {
                                /** @constant */
                                kind: "custom";
                                description: string;
                                /**
                                 * @default unit
                                 * @enum {string}
                                 */
                                unit?: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                                /** @enum {string} */
                                capexGroup: "pv" | "storage" | "other";
                                quantity?: number;
                                unitPriceIls: number;
                                unitCostIls?: number | null;
                            })[];
                            /** @default 0 */
                            discountPct?: number;
                        } | null;
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["DesignDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/designs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** A design with its input, the engine's full result and the assumptions made */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["DesignDetail"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        /** Delete a design */
        delete: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                204: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/designs/{id}/sensitivity": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Sensitivity of a design: each assumption moved down and up while the others stay (SIZ-10) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["DesignSensitivity"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{id}/load-profiles": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Meter files saved on a project (without the hourly series) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items: components["schemas"]["LoadProfileDto"][];
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        /** Read an IEC meter file (CSV or Excel) and save its hourly consumption on the project */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        name: string;
                        csv?: string;
                        xlsx?: string;
                        /** @enum {string} */
                        decimalFormat?: "dot" | "comma";
                        /** @enum {string} */
                        productionWithoutExport?: "assumeAllExported" | "assumeAllSelfConsumed";
                        meterRoles?: {
                            [key: string]: "consumption" | "production" | "bidirectional" | "ignore";
                        };
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["LoadProfileDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/load-profiles/{id}/holy-backup": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Energy in each Shabbat and holiday window of the meter file, and the battery each chain length needs */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["HolyBackup"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/load-profiles/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Delete a saved meter file (refused while a design uses it) */
        delete: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                204: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{id}/load-estimates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Consumption estimates saved on a project */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items: components["schemas"]["LoadEstimateDto"][];
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        /** Save a consumption estimate on a project: a consumer inventory, or the kWh of bills */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        name: string;
                        data: {
                            /** @constant */
                            kind: "inventory";
                            devices: {
                                name: string;
                                /**
                                 * @default general
                                 * @enum {string}
                                 */
                                category?: "hvac" | "lighting" | "kitchen" | "operations" | "office" | "general" | "other";
                                location?: string;
                                watts?: number;
                                horsepower?: number;
                                quantity: number;
                                /** @default 1 */
                                dutyFactor?: number;
                                schedule: {
                                    days: number[];
                                    fromHour: number;
                                    toHour: number;
                                    months?: number[];
                                    hebrewRanges?: {
                                        from: {
                                            month: number;
                                            day: number;
                                        };
                                        to: {
                                            month: number;
                                            day: number;
                                        };
                                    }[];
                                    /** @default false */
                                    offOnHolyDays?: boolean;
                                };
                            }[];
                            /** @default 1 */
                            diversity?: number;
                        } | {
                            /** @constant */
                            kind: "bills";
                            /** @enum {string} */
                            propertyType: "private_home" | "office" | "school" | "academic" | "yeshiva_dormitory" | "synagogue" | "hotel" | "guest_units" | "retail" | "industrial_day";
                            periods: {
                                months: number[];
                                kwh: number;
                            }[];
                        };
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["LoadEstimateDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/load-estimates/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** One consumption estimate */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["LoadEstimateDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        /** Change a consumption estimate (refused while a design uses it) */
        put: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        name: string;
                        data: {
                            /** @constant */
                            kind: "inventory";
                            devices: {
                                name: string;
                                /**
                                 * @default general
                                 * @enum {string}
                                 */
                                category?: "hvac" | "lighting" | "kitchen" | "operations" | "office" | "general" | "other";
                                location?: string;
                                watts?: number;
                                horsepower?: number;
                                quantity: number;
                                /** @default 1 */
                                dutyFactor?: number;
                                schedule: {
                                    days: number[];
                                    fromHour: number;
                                    toHour: number;
                                    months?: number[];
                                    hebrewRanges?: {
                                        from: {
                                            month: number;
                                            day: number;
                                        };
                                        to: {
                                            month: number;
                                            day: number;
                                        };
                                    }[];
                                    /** @default false */
                                    offOnHolyDays?: boolean;
                                };
                            }[];
                            /** @default 1 */
                            diversity?: number;
                        } | {
                            /** @constant */
                            kind: "bills";
                            /** @enum {string} */
                            propertyType: "private_home" | "office" | "school" | "academic" | "yeshiva_dormitory" | "synagogue" | "hotel" | "guest_units" | "retail" | "industrial_day";
                            periods: {
                                months: number[];
                                kwh: number;
                            }[];
                        };
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["LoadEstimateDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        post?: never;
        /** Delete a consumption estimate (refused while a design uses it) */
        delete: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                204: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{id}/load-sources": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Every consumption source of a project side by side (E-07): annual kWh, months, the average day, and which disagree */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["LoadSources"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{id}/files": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Files of a project (without their content) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items: components["schemas"]["FileDto"][];
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        /** Add a file to a project (PDF, photo, or a CSV/XLSX meter export; up to 10 MB) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        name: string;
                        base64: string;
                        thumbnail?: string;
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["FileDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/files/{id}/content": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Download a file (always as an attachment) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/files/{id}/thumbnail": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** A preview of an image file (B-06), made by the browser that uploaded it */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/files/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Delete a file */
        delete: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                204: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/files/{id}/weather": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** What an EPW weather file gives on the project's site (E-09): place, irradiance and expected kWh per kWp */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["WeatherSummary"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/files/{id}/import-meter": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Read a stored CSV or XLSX meter export into a meter file of its project (F-05) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        name?: string;
                        /** @enum {string} */
                        decimalFormat?: "dot" | "comma";
                        /** @enum {string} */
                        productionWithoutExport?: "assumeAllExported" | "assumeAllSelfConsumed";
                        meterRoles?: {
                            [key: string]: "consumption" | "production" | "bidirectional" | "ignore";
                        };
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["LoadProfileDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{id}/intake-links": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Data-form links of a project, with what each customer sent */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items: components["schemas"]["IntakeLinkDto"][];
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        /** A link to a form where the customer gives consumption data and files (optionally emailed) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** Format: email */
                        email?: string;
                        note?: string;
                        /** @default 30 */
                        days?: number;
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            id: string;
                            /** @enum {unknown} */
                            status: "open" | "revoked" | "expired" | "submitted";
                            reference: string;
                            createdAt: string;
                            expiresAt: string;
                            submittedAt: null | string;
                            submission: null | {
                                contact?: {
                                    name?: string;
                                    phone?: string;
                                    email?: string;
                                };
                                propertyType?: string;
                                /** @enum {unknown} */
                                tariff?: "unknown" | "flat" | "tou";
                                /** @enum {unknown} */
                                meter?: "unknown" | "regular" | "smart";
                                notes?: string;
                                estimates?: string[];
                            };
                            files: number;
                            token: string;
                            path: string;
                            emailed: boolean;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/intake-links/{id}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Cancel a data-form link: it stops working at once */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            id: string;
                            /** @constant */
                            status: "revoked";
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/intake/{token}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The data form behind a link: the company, the saved draft and the files sent so far */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    token: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["IntakeForm"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/intake/{token}/draft": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Save the form as it is, to come back to it later (POR-06) */
        put: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    token: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        draft: {
                            [key: string]: unknown;
                        };
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /** @constant */
                            saved: true;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/intake/{token}/files": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Add a file to the form: an IEC meter export, a bill, or a photo of one (POR-05) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    token: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        name: string;
                        base64: string;
                        thumbnail?: string;
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["IntakeFile"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/intake/{token}/files/{fileId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Remove a file the customer added, before the form is sent */
        delete: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    token: string;
                    fileId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                204: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/intake/{token}/submit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Send the form: its inventory and bills become estimates on the project (POR-06, POR-07) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    token: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @constant */
                        consent: true;
                        /** @default {} */
                        contact?: {
                            name?: string;
                            phone?: string;
                            email?: string;
                        };
                        /** @enum {string} */
                        propertyType?: "private_home" | "office" | "school" | "academic" | "yeshiva_dormitory" | "synagogue" | "hotel" | "guest_units" | "retail" | "industrial_day";
                        /**
                         * @default unknown
                         * @enum {string}
                         */
                        tariff?: "flat" | "tou" | "unknown";
                        /**
                         * @default unknown
                         * @enum {string}
                         */
                        meter?: "regular" | "smart" | "unknown";
                        /** @default [] */
                        bills?: {
                            months: number[];
                            kwh: number;
                        }[];
                        /** @default [] */
                        devices?: {
                            name: string;
                            /**
                             * @default general
                             * @enum {string}
                             */
                            category?: "hvac" | "lighting" | "kitchen" | "operations" | "office" | "general" | "other";
                            location?: string;
                            watts?: number;
                            horsepower?: number;
                            quantity: number;
                            /** @default 1 */
                            dutyFactor?: number;
                            schedule: {
                                days: number[];
                                fromHour: number;
                                toHour: number;
                                months?: number[];
                                hebrewRanges?: {
                                    from: {
                                        month: number;
                                        day: number;
                                    };
                                    to: {
                                        month: number;
                                        day: number;
                                    };
                                }[];
                                /** @default false */
                                offOnHolyDays?: boolean;
                            };
                        }[];
                        notes?: string;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /** @constant */
                            status: "submitted";
                            reference: string;
                            submittedAt: string;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Search customers (name, phone, email, tax id, locality), projects and proposals by number */
        get: {
            parameters: {
                query: {
                    q: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["SearchResults"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/accessibility": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The company's accessibility statement details */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["AccessibilityStatement"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/public/accessibility/{token}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The accessibility statement of the company behind a customer's link */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    token: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["AccessibilityStatement"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{id}/proposals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Proposals of a project with their current version */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items: components["schemas"]["ProposalDto"][];
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        /** Create a proposal from a design (version 1, draft) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** Format: uuid */
                        designId: string;
                        templateId?: string;
                        /** @default {} */
                        lineDescriptions?: {
                            pv?: string | null;
                            storage?: string | null;
                            other?: string | null;
                        };
                        /** @default 0 */
                        discountPct?: number;
                        validityDays?: number;
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["ProposalDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/proposals/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** A proposal with its versions, share links and evidence log */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["ProposalDetail"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/proposals/{id}/versions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Create a new version (the current one is superseded and its share links stop working) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** Format: uuid */
                        designId: string;
                        templateId?: string;
                        /** @default {} */
                        lineDescriptions?: {
                            pv?: string | null;
                            storage?: string | null;
                            other?: string | null;
                        };
                        /** @default 0 */
                        discountPct?: number;
                        validityDays?: number;
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["ProposalDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/proposals/{id}/submit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Submit the current version: approved at once, or sent for approval when the discount needs it */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["ProposalDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/proposals/{id}/approve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Approve a version whose discount needs approval */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["ProposalDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/proposals/{id}/links": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Create a share link for the customer portal (the token is returned once), and optionally email it to the customer */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** Format: email */
                        email?: string;
                        note?: string;
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            id: string;
                            token: string;
                            path: string;
                            expiresAt: string;
                            emailed: boolean;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/proposals/{id}/links/{linkId}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Stop a share link from working */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                    linkId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            id: string;
                            revokedAt: string;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/proposals/{id}/versions/{versionId}/document": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The version's document (HTML, A4) as the customer sees it */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                    versionId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["ProposalDocument"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/proposals/{id}/versions/{versionId}/pdf": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The version's document as PDF */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                    versionId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/portal/{token}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The proposal behind a share link (records the view) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    token: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["PortalProposal"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/portal/{token}/sign": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Accept and sign the proposal (simple electronic signature with an evidence record) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    token: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        name: string;
                        /** @constant */
                        consent: true;
                        otp?: string;
                        signaturePng?: string;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /** @constant */
                            status: "signed";
                            signedAt: string;
                            documentSha256: string;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/portal/{token}/otp": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Send a one-time signing code by email (Q-08): to the customer's address on file, or the one given */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    token: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** Format: email */
                        email?: string;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            sentTo: string;
                            expiresAt: string;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/portal/{token}/decline": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Decline the proposal */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    token: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        reason?: string;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /** @constant */
                            status: "declined";
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/portal/{token}/pdf": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The proposal as PDF */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    token: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/members": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Active members of the company, to assign work to (names and emails only) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items: components["schemas"]["MemberOption"][];
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/team": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Members (with roles and status) and invitations of the company */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Team"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/invitations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Invite someone by email; the answer holds the link's token, shown once */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** Format: email */
                        email: string;
                        roles: ("owner" | "admin" | "sales" | "engineer" | "viewer")[];
                        /** @default false */
                        sendEmail?: boolean;
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            invitation: components["schemas"]["InvitationDto"];
                            token: string;
                            emailed: boolean;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/invitations/{id}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Revoke an invitation that was not used yet */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["InvitationDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/members/{userId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Change a member's roles, or deactivate (immediately) and reactivate them */
        patch: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    userId: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        roles?: ("owner" | "admin" | "sales" | "engineer" | "viewer")[];
                        active?: boolean;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            userId: string;
                            roles: ("owner" | "admin" | "sales" | "engineer" | "viewer")[];
                            active: boolean;
                            disabledAt: null | string;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        trace?: never;
    };
    "/v1/members/{userId}/transfer": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Hand every project a member is responsible for to another active member */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    userId: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** Format: uuid */
                        toUserId: string;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            projects: number;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/companies": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The companies the signed-in person is an active member of */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items: components["schemas"]["CompanyChoice"][];
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/invitations/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** What an invitation link offers: the company, the email it is for, the roles */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        token: string;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["InvitationPreview"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/invitations/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Join the company of an invitation, as the signed-in person (the verified email must match) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        token: string;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["InvitationAccepted"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/designs/{id}/export.xlsx": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** A design as an Excel workbook: summary, cash flow, energy and the regulation values used */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/catalog/export.xlsx": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The catalog as an Excel workbook: a sheet per category with specs and the prices of a version */
        get: {
            parameters: {
                query?: {
                    priceListId?: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/load-profiles/{id}/export.xlsx": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** A saved meter file as an Excel workbook: hourly, daily and monthly data, peak days, exceptions, Shabbat and holidays, quality, tariff */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/analysis/meter-file/export.xlsx": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** A meter file that is not saved, as the same Excel workbook as a saved one (Shabbat and holiday times at the company's default location) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        csv?: string;
                        xlsx?: string;
                        /** @enum {string} */
                        decimalFormat?: "dot" | "comma";
                        /** @enum {string} */
                        productionWithoutExport?: "assumeAllExported" | "assumeAllSelfConsumed";
                        meterRoles?: {
                            [key: string]: "consumption" | "production" | "bidirectional" | "ignore";
                        };
                        /** @enum {string} */
                        partialHours?: "missing" | "scale";
                        tariffPlan?: {
                            /** @constant */
                            kind: "flat";
                            /** @default residential */
                            segment?: string;
                            priceAgorot?: number;
                        } | {
                            /** @constant */
                            kind: "tou";
                            /** @default LV */
                            voltage?: string;
                        } | {
                            /** @constant */
                            kind: "supplier";
                            /** @enum {string} */
                            base: "flat" | "tou";
                            /** @default residential */
                            segment?: string;
                            /** @default LV */
                            voltage?: string;
                            discount: number;
                            /** @default [] */
                            windows?: {
                                days: number[];
                                fromHour: number;
                                toHour: number;
                                discount: number;
                            }[];
                        };
                        name: string;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/catalog/items": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Catalog items with their price in a price-list version (the one in force today by default) */
        get: {
            parameters: {
                query?: {
                    q?: string;
                    limit?: number;
                    offset?: number;
                    category?: "panel" | "inverter" | "battery" | "mounting" | "installation" | "protection" | "addon" | "service";
                    active?: "true" | "all";
                    priceListId?: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["CatalogPage"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        /** Add an item; its specs are checked against its category */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @constant */
                        category: "panel";
                        specs: {
                            powerW: number;
                            lengthMm: number;
                            widthMm: number;
                            efficiency?: number | null;
                            /** @default 0 */
                            spacingM2?: number;
                            degradationFirstYear?: number | null;
                            degradationAnnual?: number | null;
                            warrantyYears?: number | null;
                        };
                        manufacturer: string;
                        model: string;
                        sku?: string | null;
                        /**
                         * @default unit
                         * @enum {string}
                         */
                        unit?: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                        capexGroup?: ("pv" | "storage" | "other") | null;
                        /** @default {} */
                        rules?: {
                            maxParallel?: number | null;
                            maxPerInverter?: number | null;
                            bmsIncluded?: boolean | null;
                            compatGroup?: string | null;
                        };
                        /** @default true */
                        active?: boolean;
                        imageId?: string | null;
                    } | {
                        /** @constant */
                        category: "inverter";
                        specs: {
                            /** @enum {string} */
                            type: "grid" | "hybrid" | "offgrid";
                            acKw: number;
                            dcMinV?: number | null;
                            dcMaxV?: number | null;
                            mpptCount: number;
                            maxDcAcRatio?: number | null;
                            phases: 1 | 3;
                            /** @default [] */
                            batteryGroups?: string[];
                            warrantyYears?: number | null;
                        };
                        manufacturer: string;
                        model: string;
                        sku?: string | null;
                        /**
                         * @default unit
                         * @enum {string}
                         */
                        unit?: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                        capexGroup?: ("pv" | "storage" | "other") | null;
                        /** @default {} */
                        rules?: {
                            maxParallel?: number | null;
                            maxPerInverter?: number | null;
                            bmsIncluded?: boolean | null;
                            compatGroup?: string | null;
                        };
                        /** @default true */
                        active?: boolean;
                        imageId?: string | null;
                    } | {
                        /** @constant */
                        category: "battery";
                        specs: {
                            nominalKwh: number;
                            depthOfDischarge: number;
                            roundTripEfficiency?: number | null;
                            cRate: number;
                            voltageV?: number | null;
                            warrantyYears?: number | null;
                            warrantyCycles?: number | null;
                            warrantyCapacityShare?: number | null;
                            degradationAnnual?: number | null;
                        };
                        manufacturer: string;
                        model: string;
                        sku?: string | null;
                        /**
                         * @default unit
                         * @enum {string}
                         */
                        unit?: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                        capexGroup?: ("pv" | "storage" | "other") | null;
                        /** @default {} */
                        rules?: {
                            maxParallel?: number | null;
                            maxPerInverter?: number | null;
                            bmsIncluded?: boolean | null;
                            compatGroup?: string | null;
                        };
                        /** @default true */
                        active?: boolean;
                        imageId?: string | null;
                    } | {
                        /** @constant */
                        category: "mounting";
                        /** @default {} */
                        specs?: {
                            description?: string | null;
                        };
                        manufacturer: string;
                        model: string;
                        sku?: string | null;
                        /**
                         * @default unit
                         * @enum {string}
                         */
                        unit?: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                        capexGroup?: ("pv" | "storage" | "other") | null;
                        /** @default {} */
                        rules?: {
                            maxParallel?: number | null;
                            maxPerInverter?: number | null;
                            bmsIncluded?: boolean | null;
                            compatGroup?: string | null;
                        };
                        /** @default true */
                        active?: boolean;
                        imageId?: string | null;
                    } | {
                        /** @constant */
                        category: "installation";
                        /** @default {} */
                        specs?: {
                            description?: string | null;
                        };
                        manufacturer: string;
                        model: string;
                        sku?: string | null;
                        /**
                         * @default unit
                         * @enum {string}
                         */
                        unit?: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                        capexGroup?: ("pv" | "storage" | "other") | null;
                        /** @default {} */
                        rules?: {
                            maxParallel?: number | null;
                            maxPerInverter?: number | null;
                            bmsIncluded?: boolean | null;
                            compatGroup?: string | null;
                        };
                        /** @default true */
                        active?: boolean;
                        imageId?: string | null;
                    } | {
                        /** @constant */
                        category: "protection";
                        /** @default {} */
                        specs?: {
                            description?: string | null;
                        };
                        manufacturer: string;
                        model: string;
                        sku?: string | null;
                        /**
                         * @default unit
                         * @enum {string}
                         */
                        unit?: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                        capexGroup?: ("pv" | "storage" | "other") | null;
                        /** @default {} */
                        rules?: {
                            maxParallel?: number | null;
                            maxPerInverter?: number | null;
                            bmsIncluded?: boolean | null;
                            compatGroup?: string | null;
                        };
                        /** @default true */
                        active?: boolean;
                        imageId?: string | null;
                    } | {
                        /** @constant */
                        category: "addon";
                        /** @default {} */
                        specs?: {
                            description?: string | null;
                        };
                        manufacturer: string;
                        model: string;
                        sku?: string | null;
                        /**
                         * @default unit
                         * @enum {string}
                         */
                        unit?: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                        capexGroup?: ("pv" | "storage" | "other") | null;
                        /** @default {} */
                        rules?: {
                            maxParallel?: number | null;
                            maxPerInverter?: number | null;
                            bmsIncluded?: boolean | null;
                            compatGroup?: string | null;
                        };
                        /** @default true */
                        active?: boolean;
                        imageId?: string | null;
                    } | {
                        /** @constant */
                        category: "service";
                        /** @default {} */
                        specs?: {
                            description?: string | null;
                        };
                        manufacturer: string;
                        model: string;
                        sku?: string | null;
                        /**
                         * @default unit
                         * @enum {string}
                         */
                        unit?: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                        capexGroup?: ("pv" | "storage" | "other") | null;
                        /** @default {} */
                        rules?: {
                            maxParallel?: number | null;
                            maxPerInverter?: number | null;
                            bmsIncluded?: boolean | null;
                            compatGroup?: string | null;
                        };
                        /** @default true */
                        active?: boolean;
                        imageId?: string | null;
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["CatalogItemDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/catalog/items/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Replace an item's details (its category stays) */
        put: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @constant */
                        category: "panel";
                        specs: {
                            powerW: number;
                            lengthMm: number;
                            widthMm: number;
                            efficiency?: number | null;
                            /** @default 0 */
                            spacingM2?: number;
                            degradationFirstYear?: number | null;
                            degradationAnnual?: number | null;
                            warrantyYears?: number | null;
                        };
                        manufacturer: string;
                        model: string;
                        sku?: string | null;
                        /**
                         * @default unit
                         * @enum {string}
                         */
                        unit?: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                        capexGroup?: ("pv" | "storage" | "other") | null;
                        /** @default {} */
                        rules?: {
                            maxParallel?: number | null;
                            maxPerInverter?: number | null;
                            bmsIncluded?: boolean | null;
                            compatGroup?: string | null;
                        };
                        /** @default true */
                        active?: boolean;
                        imageId?: string | null;
                    } | {
                        /** @constant */
                        category: "inverter";
                        specs: {
                            /** @enum {string} */
                            type: "grid" | "hybrid" | "offgrid";
                            acKw: number;
                            dcMinV?: number | null;
                            dcMaxV?: number | null;
                            mpptCount: number;
                            maxDcAcRatio?: number | null;
                            phases: 1 | 3;
                            /** @default [] */
                            batteryGroups?: string[];
                            warrantyYears?: number | null;
                        };
                        manufacturer: string;
                        model: string;
                        sku?: string | null;
                        /**
                         * @default unit
                         * @enum {string}
                         */
                        unit?: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                        capexGroup?: ("pv" | "storage" | "other") | null;
                        /** @default {} */
                        rules?: {
                            maxParallel?: number | null;
                            maxPerInverter?: number | null;
                            bmsIncluded?: boolean | null;
                            compatGroup?: string | null;
                        };
                        /** @default true */
                        active?: boolean;
                        imageId?: string | null;
                    } | {
                        /** @constant */
                        category: "battery";
                        specs: {
                            nominalKwh: number;
                            depthOfDischarge: number;
                            roundTripEfficiency?: number | null;
                            cRate: number;
                            voltageV?: number | null;
                            warrantyYears?: number | null;
                            warrantyCycles?: number | null;
                            warrantyCapacityShare?: number | null;
                            degradationAnnual?: number | null;
                        };
                        manufacturer: string;
                        model: string;
                        sku?: string | null;
                        /**
                         * @default unit
                         * @enum {string}
                         */
                        unit?: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                        capexGroup?: ("pv" | "storage" | "other") | null;
                        /** @default {} */
                        rules?: {
                            maxParallel?: number | null;
                            maxPerInverter?: number | null;
                            bmsIncluded?: boolean | null;
                            compatGroup?: string | null;
                        };
                        /** @default true */
                        active?: boolean;
                        imageId?: string | null;
                    } | {
                        /** @constant */
                        category: "mounting";
                        /** @default {} */
                        specs?: {
                            description?: string | null;
                        };
                        manufacturer: string;
                        model: string;
                        sku?: string | null;
                        /**
                         * @default unit
                         * @enum {string}
                         */
                        unit?: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                        capexGroup?: ("pv" | "storage" | "other") | null;
                        /** @default {} */
                        rules?: {
                            maxParallel?: number | null;
                            maxPerInverter?: number | null;
                            bmsIncluded?: boolean | null;
                            compatGroup?: string | null;
                        };
                        /** @default true */
                        active?: boolean;
                        imageId?: string | null;
                    } | {
                        /** @constant */
                        category: "installation";
                        /** @default {} */
                        specs?: {
                            description?: string | null;
                        };
                        manufacturer: string;
                        model: string;
                        sku?: string | null;
                        /**
                         * @default unit
                         * @enum {string}
                         */
                        unit?: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                        capexGroup?: ("pv" | "storage" | "other") | null;
                        /** @default {} */
                        rules?: {
                            maxParallel?: number | null;
                            maxPerInverter?: number | null;
                            bmsIncluded?: boolean | null;
                            compatGroup?: string | null;
                        };
                        /** @default true */
                        active?: boolean;
                        imageId?: string | null;
                    } | {
                        /** @constant */
                        category: "protection";
                        /** @default {} */
                        specs?: {
                            description?: string | null;
                        };
                        manufacturer: string;
                        model: string;
                        sku?: string | null;
                        /**
                         * @default unit
                         * @enum {string}
                         */
                        unit?: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                        capexGroup?: ("pv" | "storage" | "other") | null;
                        /** @default {} */
                        rules?: {
                            maxParallel?: number | null;
                            maxPerInverter?: number | null;
                            bmsIncluded?: boolean | null;
                            compatGroup?: string | null;
                        };
                        /** @default true */
                        active?: boolean;
                        imageId?: string | null;
                    } | {
                        /** @constant */
                        category: "addon";
                        /** @default {} */
                        specs?: {
                            description?: string | null;
                        };
                        manufacturer: string;
                        model: string;
                        sku?: string | null;
                        /**
                         * @default unit
                         * @enum {string}
                         */
                        unit?: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                        capexGroup?: ("pv" | "storage" | "other") | null;
                        /** @default {} */
                        rules?: {
                            maxParallel?: number | null;
                            maxPerInverter?: number | null;
                            bmsIncluded?: boolean | null;
                            compatGroup?: string | null;
                        };
                        /** @default true */
                        active?: boolean;
                        imageId?: string | null;
                    } | {
                        /** @constant */
                        category: "service";
                        /** @default {} */
                        specs?: {
                            description?: string | null;
                        };
                        manufacturer: string;
                        model: string;
                        sku?: string | null;
                        /**
                         * @default unit
                         * @enum {string}
                         */
                        unit?: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                        capexGroup?: ("pv" | "storage" | "other") | null;
                        /** @default {} */
                        rules?: {
                            maxParallel?: number | null;
                            maxPerInverter?: number | null;
                            bmsIncluded?: boolean | null;
                            compatGroup?: string | null;
                        };
                        /** @default true */
                        active?: boolean;
                        imageId?: string | null;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["CatalogItemDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/catalog/items/{id}/duplicate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Copy an item, with its prices in every price list (CAT-07) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["CatalogItemDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/catalog/price-lists": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Price-list versions, newest first, with the one in force today marked */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items: components["schemas"]["PriceListDto"][];
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        /** Start a price-list version on a date, from another version's prices (CAT-05) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        name: string;
                        /** Format: date */
                        validFrom: string;
                        copyFrom?: string | null;
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["PriceListDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/catalog/price-lists/{id}/prices/{itemId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Set an item's price in a price-list version (shekels before VAT) */
        put: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                    itemId: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        saleIls: number;
                        costIls?: number | null;
                        supplier?: string | null;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["CatalogPrice"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        post?: never;
        /** Remove an item's price from a price-list version */
        delete: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                    itemId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                204: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/catalog/import": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Import the catalog workbook (the export's format): items matched by SKU or by manufacturer and model, and prices */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        file: string;
                        priceListId?: string | null;
                        /** @default false */
                        apply?: boolean;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["CatalogImportReport"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/images": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The company's picture library (without the pictures themselves) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items: components["schemas"]["ImageDto"][];
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        /** Add a picture to the library (JPEG, PNG or WebP, up to 1 MB) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        name: string;
                        base64: string;
                        thumbnail?: string;
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["ImageDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/images/{id}/content": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The picture itself */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/images/{id}/thumbnail": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** A small preview of the picture */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/images/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Delete a picture (items lose it; refused while a proposal template shows it) */
        delete: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                204: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        options?: never;
        head?: never;
        /** Rename a picture */
        patch: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        name: string;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["ImageDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        trace?: never;
    };
    "/v1/integrations/sheets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The company's connection to its Google Sheet, and how the last sync went */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            available: boolean;
                            /** @constant */
                            connected: false;
                        } | {
                            available: boolean;
                            /** @constant */
                            connected: true;
                            url: string;
                            username: string;
                            /** @enum {unknown} */
                            defaultCustomerKind: "individual" | "business" | "nonProfit";
                            defaultVatReclaim: boolean;
                            lastPullAt: null | string;
                            lastSync: null | components["schemas"]["SheetSyncSummary"];
                            syncing: boolean;
                            connectedAt: string;
                            /** @enum {unknown} */
                            role?: "viewer" | "editor";
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        /** Connect to the sheet: the user and password sign in once for a device token, which is kept sealed; the password is not kept */
        put: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        url: string;
                        username: string;
                        password: string;
                        /**
                         * @default business
                         * @enum {string}
                         */
                        defaultCustomerKind?: "individual" | "business" | "nonProfit";
                        /** @default false */
                        defaultVatReclaim?: boolean;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            available: boolean;
                            /** @constant */
                            connected: false;
                        } | {
                            available: boolean;
                            /** @constant */
                            connected: true;
                            url: string;
                            username: string;
                            /** @enum {unknown} */
                            defaultCustomerKind: "individual" | "business" | "nonProfit";
                            defaultVatReclaim: boolean;
                            lastPullAt: null | string;
                            lastSync: null | components["schemas"]["SheetSyncSummary"];
                            syncing: boolean;
                            connectedAt: string;
                            /** @enum {unknown} */
                            role?: "viewer" | "editor";
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        post?: never;
        /** Disconnect: the device is signed out of the sheet, and the sync state is forgotten */
        delete: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                204: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/integrations/sheets/test": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Check the connection: the script's version, and the sheet user and role it signs in as */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            version: string;
                            username: string;
                            /** @enum {unknown} */
                            role: "viewer" | "editor";
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/integrations/sheets/sync": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Sync now: take what changed in the sheet, then send what changed here */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["SheetSyncSummary"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/integrations/sheets/sample": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Add a made-up sample customer and project, marked as a sample, and sync them to the sheet */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            customerId: string;
                            projectId: string;
                            sync: components["schemas"]["SheetSyncSummary"];
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{id}/sizing": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Recent sizing runs of a project, newest first (the best size only) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items: components["schemas"]["SizingRunDto"][];
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        /** Start a sizing run: every PV × storage size in the ranges, best by the objective (background job) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        load: {
                            /** @constant */
                            kind: "annual";
                            annualKwh: number;
                            /** @enum {string} */
                            propertyType: "private_home" | "office" | "school" | "academic" | "yeshiva_dormitory" | "synagogue" | "hotel" | "guest_units" | "retail" | "industrial_day";
                        } | {
                            /** @constant */
                            kind: "meter";
                            /** Format: uuid */
                            profileId: string;
                            /** @enum {string} */
                            propertyType: "private_home" | "office" | "school" | "academic" | "yeshiva_dormitory" | "synagogue" | "hotel" | "guest_units" | "retail" | "industrial_day";
                        } | {
                            /** @constant */
                            kind: "estimate";
                            /** Format: uuid */
                            estimateId: string;
                        };
                        /** Format: uuid */
                        weatherFileId?: string;
                        /** @enum {string} */
                        metering: "fullSale" | "selfConsumptionSurplus" | "zeroExport";
                        /**
                         * @default staircase
                         * @enum {string}
                         */
                        fitTrack?: "staircase" | "accelerated";
                        /** @default false */
                        urbanPremium?: boolean;
                        /** @default false */
                        holyBackup?: boolean;
                        /** Format: date */
                        connectionRequestDate?: string;
                        firstYear?: number;
                        pv: {
                            /** @default 0 */
                            minKwp?: number;
                            maxKwp: number;
                            stepKwp: number;
                        };
                        /** @default {} */
                        storage?: {
                            /** @default 0 */
                            maxKwh?: number;
                            /** @default 10 */
                            stepKwh?: number;
                        };
                        catalog?: {
                            /** Format: uuid */
                            panelId: string;
                            /** @default null */
                            batteryId?: string | null;
                            /** @default null */
                            priceListId?: string | null;
                            /** @default 1.3 */
                            maxDcAcRatio?: number;
                        };
                        costs: {
                            pvPerKwp: number;
                            /** @default 0 */
                            pvFixed?: number;
                            /** @default 0 */
                            storagePerKwh?: number;
                            /** @default 0 */
                            storageFixed?: number;
                            /** @default 0 */
                            otherFixed?: number;
                        };
                        budgetExVat?: number;
                        minStorageKwh?: number;
                        /**
                         * @default npvAtHurdle
                         * @enum {string}
                         */
                        objective?: "npvAtHurdle" | "irr" | "totalProfit" | "payback";
                        /** @default null */
                        loan?: {
                            fraction: number;
                            rate: number;
                            years: number;
                        } | null;
                    };
                };
            };
            responses: {
                /** @description Success */
                202: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["JobDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/jobs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** A background job: status, progress, and its result or error */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["JobDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{id}/sizing-wizard": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The project's sizing wizard: saved answers, defaults, assumptions and confidence */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["WizardDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        /** Save the wizard's answers (partial answers are allowed) */
        put: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @constant */
                        v: 1;
                        /** @enum {string} */
                        state?: "none" | "pv" | "storage" | "both";
                        existingPv?: {
                            kwp?: number;
                            inverterKva?: number;
                            year?: number;
                            /** @enum {string} */
                            arrangement?: "netMetering" | "selfConsumptionSurplus" | "fullSale";
                            panelCount?: number;
                            panelWatts?: number;
                        };
                        existingStorage?: {
                            usableKwh?: number;
                            powerKw?: number;
                            year?: number;
                        };
                        goals?: ("bill" | "sale" | "backup" | "shabbat" | "independence")[];
                        /** @enum {string} */
                        propertyType?: "residential" | "business" | "institution" | "agricultural" | "industrial";
                        consumption?: {
                            /** @constant */
                            kind: "iec";
                            /** Format: uuid */
                            profileId: string;
                        } | {
                            /** @constant */
                            kind: "annual";
                            annualKwh: number;
                        } | {
                            /** @constant */
                            kind: "bill";
                            monthlyIls: number;
                            /** @default true */
                            includesVat?: boolean;
                        } | {
                            /** @constant */
                            kind: "unknown";
                        };
                        size?: {
                            floorAreaM2?: number;
                            residents?: number;
                        };
                        /** @enum {string} */
                        timing?: "day" | "eveningNight" | "aroundTheClock" | "shabbat";
                        site?: {
                            areaM2?: number;
                            /** @enum {string} */
                            roofType?: "flat" | "pitched" | "other";
                            /** @enum {string} */
                            shading?: "none" | "partial" | "heavy";
                        };
                        connection?: {
                            /** @constant */
                            kind: "3x25";
                        } | {
                            /** @constant */
                            kind: "3x40";
                        } | {
                            /** @constant */
                            kind: "3x63";
                        } | {
                            /** @constant */
                            kind: "other";
                            amps: number;
                        } | {
                            /** @constant */
                            kind: "unknown";
                        };
                        backup?: {
                            criticalKw: number;
                            hours: number;
                        };
                        budget?: {
                            maxIls: number;
                            /** @default true */
                            includesVat?: boolean;
                            /** @default null */
                            loan?: {
                                rate: number;
                                years: number;
                            } | null;
                        };
                        /** @enum {string} */
                        vat?: "yes" | "no";
                        /** @enum {string} */
                        costSource?: "catalog" | "manual";
                        costs?: {
                            /** @default 0 */
                            pvPerKwp?: number;
                            /** @default 0 */
                            storagePerKwh?: number;
                            /** @default 0 */
                            pvFixed?: number;
                            /** @default 0 */
                            storageFixed?: number;
                            /** @default 0 */
                            otherFixed?: number;
                        };
                        /** @default [] */
                        skipped?: ("state" | "existingPv" | "existingStorage" | "goals" | "propertyType" | "consumption" | "size" | "timing" | "site" | "connection" | "backup" | "budget" | "vat" | "costs")[];
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["WizardDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/projects/{id}/sizing-wizard/run": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Start a sizing run from the wizard's saved answers (background job) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                202: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["JobDto"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/proposal-templates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Proposal templates: the built-in ones and the company's, the company default marked */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["TemplateList"];
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        /** A new company template, copied from a built-in or a company template */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        copyFrom: string;
                        name: string;
                    };
                };
            };
            responses: {
                /** @description Success */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            template: components["schemas"]["ProposalTemplate"];
                            builtIn: boolean;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/proposal-templates/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** A proposal template with its sections */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            template: components["schemas"]["ProposalTemplate"];
                            builtIn: boolean;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        /** Replace a company template's name, accent and sections (built-in templates are read-only) */
        put: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        name: string;
                        /** @default #14243a */
                        accent?: string;
                        sections: ({
                            /** @constant */
                            kind: "cover";
                            title: string;
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        } | {
                            /** @constant */
                            kind: "header";
                            title: string;
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        } | {
                            /** @constant */
                            kind: "text";
                            heading?: string;
                            body: string;
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        } | {
                            /** @constant */
                            kind: "system";
                            heading: string;
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        } | {
                            /** @constant */
                            kind: "pricing";
                            heading: string;
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        } | {
                            /** @constant */
                            kind: "economics";
                            heading: string;
                            /**
                             * @default full
                             * @enum {string}
                             */
                            detail?: "full" | "summary";
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        } | {
                            /** @constant */
                            kind: "assumptions";
                            heading: string;
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        } | {
                            /** @constant */
                            kind: "signature";
                            heading: string;
                            body?: string;
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        } | {
                            /** @constant */
                            kind: "pageBreak";
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        } | {
                            /** @constant */
                            kind: "image";
                            /** @enum {string} */
                            source: "library" | "equipment";
                            /** Format: uuid */
                            imageId?: string;
                            caption?: string;
                            /**
                             * @default full
                             * @enum {string}
                             */
                            size?: "full" | "half";
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        })[];
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            template: components["schemas"]["ProposalTemplate"];
                            builtIn: boolean;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        post?: never;
        /** Archive a company template (versions made with it keep their own copy) */
        delete: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                204: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/proposal-templates/{id}/default": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Make a template the one new proposals start from */
        put: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            defaultId: string;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/proposal-templates/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Render a template with made-up data, to see it while it is edited or chosen */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        name: string;
                        /** @default #14243a */
                        accent?: string;
                        sections: ({
                            /** @constant */
                            kind: "cover";
                            title: string;
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        } | {
                            /** @constant */
                            kind: "header";
                            title: string;
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        } | {
                            /** @constant */
                            kind: "text";
                            heading?: string;
                            body: string;
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        } | {
                            /** @constant */
                            kind: "system";
                            heading: string;
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        } | {
                            /** @constant */
                            kind: "pricing";
                            heading: string;
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        } | {
                            /** @constant */
                            kind: "economics";
                            heading: string;
                            /**
                             * @default full
                             * @enum {string}
                             */
                            detail?: "full" | "summary";
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        } | {
                            /** @constant */
                            kind: "assumptions";
                            heading: string;
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        } | {
                            /** @constant */
                            kind: "signature";
                            heading: string;
                            body?: string;
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        } | {
                            /** @constant */
                            kind: "pageBreak";
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        } | {
                            /** @constant */
                            kind: "image";
                            /** @enum {string} */
                            source: "library" | "equipment";
                            /** Format: uuid */
                            imageId?: string;
                            caption?: string;
                            /**
                             * @default full
                             * @enum {string}
                             */
                            size?: "full" | "half";
                            /** @enum {string} */
                            showIf?: "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
                        })[];
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            html: string;
                            unknownFields: string[];
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/customers/{id}/personal-data": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Everything held about a customer, as a JSON file (a data subject's access request) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/customers/{id}/erase": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Erase a customer's personal data on request: meter data, contacts, notes, portal links and unsigned proposals go; signed proposals stay as records */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @constant */
                        confirm: true;
                    };
                };
            };
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            loadProfiles: number;
                            activities: number;
                            contacts: number;
                            links: number;
                            files: number;
                            versionsRemoved: number;
                            proposalsRemoved: number;
                            signedKept: number;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/privacy/retention": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Apply the company's retention policy now: remove meter data older than its limit */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            months: null | number;
                            removed: number;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/company/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Everything the company holds, one JSON file per table in a zip (end of contract, PLT-04) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/email/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Whether this deployment sends email (the screens offer sending, or copying a link) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            enabled: boolean;
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/email/outbox": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The company's latest outgoing emails and their delivery status (no message bodies) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Success */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items: components["schemas"]["OutboxItem"][];
                        };
                    };
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not authenticated */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a member of the company, or missing permission */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not found (or belongs to another company) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The calculation cannot run with these inputs (explained error) */
                422: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        AccessibilityStatement: {
            company: string;
            contact: {
                name: null | string;
                phone: null | string;
                email: null | string;
                address: null | string;
            };
            updated: string;
        };
        ActivityDto: {
            id: string;
            projectId: string;
            /** @enum {unknown} */
            kind: "note" | "call" | "meeting" | "task" | "stageChange";
            text: string;
            dueAt: null | string;
            doneAt: null | string;
            createdBy: null | string;
            createdAt: string;
        };
        Assumption: {
            code: string;
            params?: {
                [key: string]: string | number;
            };
        };
        AuditEntry: {
            id: number;
            occurredAt: string;
            actorUserId: null | string;
            requestId: null | string;
            action: string;
            entity: string;
            entityId: null | string;
            changes: unknown;
        };
        BomCheck: {
            /** @enum {unknown} */
            code: "NO_INVERTER" | "DC_AC_HIGH" | "BATTERY_NO_INVERTER" | "BATTERY_INCOMPATIBLE" | "BATTERY_PER_INVERTER" | "MAX_PARALLEL" | "ROOF_AREA";
            params: {
                [key: string]: string | number;
            };
        };
        BomProblem: {
            line: number;
            /** @enum {unknown} */
            code: "ITEM_NOT_FOUND" | "ITEM_INACTIVE" | "NO_PRICE" | "QUANTITY_REQUIRED";
        };
        CashFlowRow: {
            year: number;
            opYear: number;
            sales: number;
            premium: number;
            savings: number;
            generator: number;
            opex: number;
            replacement: number;
            depreciation: number;
            interest: number;
            principal: number;
            tax: number;
            equityCf: number;
            projectCf: number;
            cumulativeEquity: number;
        };
        CatalogImportReport: {
            applied: boolean;
            created: number;
            updated: number;
            unchanged: number;
            prices: number;
            sheets: {
                name: string;
                category: null | string;
                rows: number;
            }[];
            issues: {
                sheet: string;
                row: null | number;
                column: null | string;
                /** @enum {unknown} */
                code: "NO_HEADER" | "REQUIRED" | "INVALID" | "DUPLICATE_IN_FILE" | "CATEGORY_MISMATCH" | "DUPLICATE_SKU";
            }[];
            ignoredColumns: string[];
            lines: {
                sheet: string;
                row: number;
                /** @enum {unknown} */
                action: "create" | "update" | "unchanged";
                name: string;
            }[];
        };
        CatalogItemDto: {
            id: string;
            /** @enum {unknown} */
            category: "panel" | "inverter" | "battery" | "mounting" | "installation" | "protection" | "addon" | "service";
            manufacturer: string;
            model: string;
            sku: null | string;
            /** @enum {unknown} */
            unit: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
            /** @enum {unknown} */
            capexGroup: "pv" | "storage" | "other";
            specs: {
                [key: string]: unknown;
            };
            rules: {
                [key: string]: unknown;
            };
            active: boolean;
            footprintM2?: number;
            imageId: null | string;
            createdAt: string;
            updatedAt: string;
            price: null | components["schemas"]["CatalogPrice"];
        };
        CatalogPage: {
            priceList: null | components["schemas"]["PriceListDto"];
            costVisible: boolean;
            items: components["schemas"]["CatalogItemDto"][];
        };
        CatalogPrice: {
            saleIls: number;
            costIls?: null | number;
            marginShare?: null | number;
            supplier?: null | string;
        };
        Combination: {
            panel: null | components["schemas"]["CombinationPart"];
            inverter: null | components["schemas"]["CombinationPart"];
            storageInverter: null | components["schemas"]["CombinationPart"];
            battery: null | components["schemas"]["CombinationPart"];
            kwp: number;
            batteryKwh: number;
            inverterAcKw: number;
            dcAcRatio: null | number;
            panelAreaM2: null | number;
            priceIls: number;
        };
        CombinationPart: {
            itemId: string;
            count: number;
        };
        CompanyChoice: {
            tenantId: string;
            name: string;
            roles: ("owner" | "admin" | "sales" | "engineer" | "viewer")[];
        };
        ContactDto: {
            id: string;
            customerId: string;
            name: string;
            role?: null | string;
            phone?: null | string;
            email?: null | string;
        };
        CustomerDetail: {
            contacts: components["schemas"]["ContactDto"][];
            sites: components["schemas"]["SiteDto"][];
            id: string;
            createdAt: string;
            updatedAt: string;
            /** @enum {unknown} */
            kind: "individual" | "business" | "nonProfit";
            name: string;
            vatReclaim: boolean;
            taxId?: null | string;
            phone?: null | string;
            email?: null | string;
            address?: null | string;
            locality?: null | string;
            notes?: null | string;
        };
        CustomerDto: {
            id: string;
            createdAt: string;
            updatedAt: string;
            /** @enum {unknown} */
            kind: "individual" | "business" | "nonProfit";
            name: string;
            vatReclaim: boolean;
            taxId?: null | string;
            phone?: null | string;
            email?: null | string;
            address?: null | string;
            locality?: null | string;
            notes?: null | string;
        };
        DesignBomDto: {
            priceList: null | {
                id: string;
                name: string;
                validFrom: string;
            };
            checks: components["schemas"]["BomCheck"][];
            costVisible: boolean;
            priced: {
                system: {
                    kwp: number;
                    batteryKwh: number;
                    kwpFromPanels: boolean;
                    kwhFromBatteries: boolean;
                };
                discountPct: number;
                problems: components["schemas"]["BomProblem"][];
                panels: {
                    count: number;
                    areaM2: null | number;
                };
                inverterAcKw: number;
                dcAcRatio: null | number;
                listIls: number;
                linesNetIls: number;
                discountIls: number;
                netIls: number;
                byGroup: {
                    pv: number;
                    storage: number;
                    other: number;
                };
                costIls: null | number;
                marginIls: null | number;
                marginShare: null | number;
                lines: {
                    /** @enum {unknown} */
                    unit: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                    /** @enum {unknown} */
                    kind: "custom" | "item";
                    itemId: null | string;
                    quantity: number;
                    discountPct: number;
                    /** @enum {unknown} */
                    capexGroup: "pv" | "storage" | "other";
                    unitPriceIls: number;
                    description: string;
                    listIls: number;
                    netIls: number;
                    /** @enum {unknown} */
                    category: null | "panel" | "inverter" | "battery" | "mounting" | "installation" | "protection" | "addon" | "service";
                    manufacturer: null | string;
                    model: null | string;
                    sku: null | string;
                    count: null | number;
                    /** @enum {unknown} */
                    quantitySource: "batteryKwh" | "entered" | "panelKwp" | "systemKwp" | "systemKwh";
                    unitCostIls?: null | number;
                    costIls?: null | number;
                }[];
                linesWithoutCost: null | number;
            };
        };
        DesignDetail: {
            input: {
                name: string;
                load: {
                    /** @constant */
                    kind: "annual";
                    annualKwh: number;
                    /** @enum {unknown} */
                    propertyType: "private_home" | "office" | "school" | "academic" | "yeshiva_dormitory" | "synagogue" | "hotel" | "guest_units" | "retail" | "industrial_day";
                } | {
                    /** @constant */
                    kind: "meter";
                    profileId: string;
                    /** @enum {unknown} */
                    propertyType: "private_home" | "office" | "school" | "academic" | "yeshiva_dormitory" | "synagogue" | "hotel" | "guest_units" | "retail" | "industrial_day";
                } | {
                    /** @constant */
                    kind: "estimate";
                    estimateId: string;
                };
                system: {
                    kwp: number;
                    batteryKwh?: number;
                    batteryInverterKw?: number;
                };
                /** @enum {unknown} */
                metering: "fullSale" | "selfConsumptionSurplus" | "zeroExport";
                capexExVat: {
                    pv: number;
                    storage?: number;
                    other?: number;
                };
                weatherFileId?: string;
                /** @enum {unknown} */
                fitTrack?: "staircase" | "accelerated";
                urbanPremium?: boolean;
                holyBackup?: boolean;
                connectionRequestDate?: string;
                firstYear?: number;
                loan?: null | {
                    fraction: number;
                    rate: number;
                    years: number;
                };
                bom?: null | {
                    lines: ({
                        /** @constant */
                        kind: "item";
                        itemId: string;
                        quantity?: number;
                        discountPct?: number;
                    } | {
                        /** @constant */
                        kind: "custom";
                        description: string;
                        /** @enum {unknown} */
                        capexGroup: "pv" | "storage" | "other";
                        unitPriceIls: number;
                        /** @enum {unknown} */
                        unit?: "unit" | "kwp" | "kwh" | "m2" | "meter" | "hour" | "lumpSum";
                        quantity?: number;
                        unitCostIls?: null | number;
                    })[];
                    priceListId?: null | string;
                    discountPct?: number;
                };
            };
            projectTitle: string;
            customerName: string;
            /** @enum {unknown} */
            customerKind: "individual" | "business" | "nonProfit";
            vatReclaim: boolean;
            result: components["schemas"]["DesignResultDto"];
            bom: null | components["schemas"]["DesignBomDto"];
            id: string;
            projectId: string;
            name: string;
            summary: components["schemas"]["DesignSummary"];
            engineVersion: string;
            regulationVersion: string;
            createdAt: string;
        };
        DesignDto: {
            id: string;
            projectId: string;
            name: string;
            summary: components["schemas"]["DesignSummary"];
            engineVersion: string;
            regulationVersion: string;
            createdAt: string;
        };
        DesignResultDto: {
            assumptions: components["schemas"]["Assumption"][];
            baseYear: number;
            firstYear: number;
            location: {
                lat: number;
                lon: number;
            };
            settings?: {
                production: {
                    yieldKwhPerKwp: number;
                    shapeExponent: number;
                    pvDegradationAnnual: number;
                    m2PerKwp: number;
                    systemLosses: number;
                    noctC: number;
                    tempCoeffPerC: number;
                    albedo: number;
                    defaultTiltDeg: number;
                    defaultAzimuthDeg: number;
                };
                battery: {
                    depthOfDischarge: number;
                    chargeEfficiency: number;
                    dischargeEfficiency: number;
                    cRate: number;
                    degradationAnnual: number;
                };
                finance: {
                    horizonYears: number;
                    discountRate: number;
                    cpiEscalation: number;
                    retailEscalation: number;
                    opexPvPerKwp: number;
                    opexStoragePerKwh: number;
                    opexFixed: number;
                    insurance: number;
                    inverterReplacementYear: number;
                    inverterReplacementShare: number;
                    batteryReplacementYear: number;
                    batteryReplacementShare: number;
                };
                defaultLocation: {
                    lat: number;
                    lon: number;
                };
                privacy: {
                    loadProfileMonths: null | number;
                };
                holy: {
                    entryOffsetMinutes: number;
                    exitOffsetMinutes: number;
                    backupMargin: number;
                };
                proposals: {
                    validityDays: number;
                    discountApprovalThreshold: number;
                    defaultTemplateId: string;
                    /** @enum {unknown} */
                    signatureOtp: "email" | "off";
                };
                profile: {
                    legalName?: null | string;
                    businessId?: null | string;
                    address?: null | string;
                    phone?: null | string;
                    email?: null | string;
                    website?: null | string;
                    accessibilityContact?: null | string;
                    accessibilityPhone?: null | string;
                    accessibilityEmail?: null | string;
                };
                branding: {
                    accent: string;
                    logoDataUrl?: null | string;
                };
                regulationOverrides: {
                    family: string;
                    validFrom: string;
                    validTo: null | string;
                    value: unknown;
                    note: string;
                    source?: string;
                }[];
            };
            explain?: components["schemas"]["ExplainNode"];
            year1: {
                project: components["schemas"]["EnergyTotals"];
                baseline: components["schemas"]["EnergyTotals"];
            };
            finance: {
                capex0: number;
                loanAmount: number;
                vatFactor: number;
                rows: components["schemas"]["CashFlowRow"][];
                chosenTrack?: string;
            };
            fitAgorotByYear: number[];
            premiumAgorotByYear: number[];
            provenance: components["schemas"]["Provenance"][];
            warnings: components["schemas"]["EngineWarning"][];
        };
        DesignSensitivity: {
            designId: string;
            base: components["schemas"]["SensitivityMetrics"];
            current: boolean;
            saved: components["schemas"]["SensitivityMetrics"];
            horizonYears: number;
            rows: {
                /** @enum {unknown} */
                variable: "discountRate" | "retailEscalation" | "capex" | "yield" | "tariff" | "cpi" | "loanRate" | "batteryDegradation";
                /** @enum {unknown} */
                kind: "relative" | "absolute";
                step: number;
                base: number;
                low: number;
                high: number;
                atLow: components["schemas"]["SensitivityMetrics"];
                atHigh: components["schemas"]["SensitivityMetrics"];
            }[];
        };
        DesignSummary: {
            kwp: number;
            batteryKwh: number;
            /** @enum {unknown} */
            metering: "fullSale" | "selfConsumptionSurplus" | "zeroExport";
            annualPvKwh: number;
            selfConsumptionShare: null | number;
            year1BenefitIls: number;
            investmentIls: number;
            npvIls: number;
            irr: null | number;
            paybackYears: null | number;
            lcoeIlsPerKwh: null | number;
            totalProfitIls: number;
            horizonYears: number;
            discountRate: number;
            estimate: boolean;
        };
        EnergyTotals: {
            pv: number;
            load: number;
            direct: number;
            pvToBattery: number;
            pvExport: number;
            curtailed: number;
            gridToBattery: number;
            batteryToLoad: number;
            gridToLoad: number;
            gridImport: number;
            batteryInWindows: number;
            loadInWindows: number;
            equivalentFullCycles: number;
            billIls: number;
        };
        EngineWarning: {
            code: string;
            message: string;
            severity: string;
        };
        EraseResult: {
            loadProfiles: number;
            activities: number;
            contacts: number;
            links: number;
            files: number;
            versionsRemoved: number;
            proposalsRemoved: number;
            signedKept: number;
        };
        EvaluationDto: {
            year1: {
                project: components["schemas"]["EnergyTotals"];
                baseline: components["schemas"]["EnergyTotals"];
            };
            finance: {
                capex0: number;
                loanAmount: number;
                vatFactor: number;
                rows: components["schemas"]["CashFlowRow"][];
                chosenTrack?: string;
            };
            fitAgorotByYear: number[];
            premiumAgorotByYear: number[];
            provenance: components["schemas"]["Provenance"][];
            warnings: components["schemas"]["EngineWarning"][];
        };
        ExplainNode: {
            id: string;
            formula: string;
            value: null | number;
            unit: string;
            children?: components["schemas"]["ExplainNode"][];
            params?: components["schemas"]["Provenance"][];
            /** @enum {unknown} */
            confidence?: "estimate" | "high" | "medium" | "low" | "unverified" | "tenant";
            note?: string;
        };
        FileDto: {
            id: string;
            projectId: string;
            name: string;
            contentType: string;
            sizeBytes: number;
            /** @enum {unknown} */
            origin: "staff" | "portal";
            fromDataForm: boolean;
            hasThumbnail?: boolean;
            createdAt: string;
        };
        HolyBackup: {
            profile: {
                id: string;
                name: string;
                projectId: string;
                from: string;
                to: string;
            };
            settings: {
                entryOffsetMinutes: number;
                exitOffsetMinutes: number;
                margin: number;
                depthOfDischarge: number;
                dischargeEfficiency: number;
            };
            location: {
                lat: number;
                lon: number;
                assumption: {
                    code: string;
                    params?: {
                        [key: string]: string | number;
                    };
                };
            };
            windows: {
                start: string;
                end: string;
                hours: number;
                chainLength: number;
                label: string;
                firstDay: string;
                energyKwh: number;
            }[];
            requirements: {
                chainLength: number;
                /** @enum {unknown} */
                basis: "measured" | "scaled";
                energyKwh: number;
                usableRequiredKwh: number;
                nominalRequiredKwh: number;
                generatorCostIls: null | number;
                futureOccurrences: number;
                nextOccurrences: string[];
            }[];
            warnings: {
                code: string;
                message: string;
                severity: string;
                params?: {
                    [key: string]: string;
                };
            }[];
        };
        ImageDto: {
            id: string;
            name: string;
            /** @enum {unknown} */
            contentType: "image/jpeg" | "image/png" | "image/webp";
            sizeBytes: number;
            hasThumbnail: boolean;
            createdAt: string;
        };
        IntakeFile: {
            id: string;
            name: string;
            sizeBytes: number;
            createdAt: string;
        };
        IntakeForm: {
            /** @enum {unknown} */
            status: "open" | "expired" | "submitted";
            reference: string;
            company: {
                name: string;
                accent: null | string;
                logoDataUrl?: null | string;
            };
            customerName: string;
            projectTitle: string;
            expiresAt: string;
            submittedAt: null | string;
            draft: {
                [key: string]: unknown;
            };
            files: components["schemas"]["IntakeFile"][];
            maxFiles: number;
        };
        IntakeLinkDto: {
            id: string;
            /** @enum {unknown} */
            status: "open" | "revoked" | "expired" | "submitted";
            reference: string;
            createdAt: string;
            expiresAt: string;
            submittedAt: null | string;
            submission: null | {
                contact?: {
                    name?: string;
                    phone?: string;
                    email?: string;
                };
                propertyType?: string;
                /** @enum {unknown} */
                tariff?: "unknown" | "flat" | "tou";
                /** @enum {unknown} */
                meter?: "unknown" | "regular" | "smart";
                notes?: string;
                estimates?: string[];
            };
            files: number;
        };
        InvitationAccepted: {
            tenantId: string;
            company: string;
            roles: ("owner" | "admin" | "sales" | "engineer" | "viewer")[];
            alreadyMember: boolean;
        };
        InvitationDto: {
            id: string;
            email: string;
            roles: ("owner" | "admin" | "sales" | "engineer" | "viewer")[];
            /** @enum {unknown} */
            status: "open" | "accepted" | "revoked" | "expired";
            createdAt: string;
            expiresAt: string;
            acceptedAt: null | string;
        };
        InvitationPreview: {
            /** @enum {unknown} */
            status: "open" | "revoked" | "expired" | "used";
            company: null | string;
            email: null | string;
            roles: ("owner" | "admin" | "sales" | "engineer" | "viewer")[];
            expiresAt: null | string;
        };
        JobDto: {
            id: string;
            /** @constant */
            kind: "sizing";
            projectId: null | string;
            /** @enum {unknown} */
            status: "queued" | "failed" | "running" | "done";
            progress: number;
            input: {
                load: {
                    /** @constant */
                    kind: "annual";
                    annualKwh: number;
                    /** @enum {unknown} */
                    propertyType: "private_home" | "office" | "school" | "academic" | "yeshiva_dormitory" | "synagogue" | "hotel" | "guest_units" | "retail" | "industrial_day";
                } | {
                    /** @constant */
                    kind: "meter";
                    profileId: string;
                    /** @enum {unknown} */
                    propertyType: "private_home" | "office" | "school" | "academic" | "yeshiva_dormitory" | "synagogue" | "hotel" | "guest_units" | "retail" | "industrial_day";
                } | {
                    /** @constant */
                    kind: "estimate";
                    estimateId: string;
                };
                /** @enum {unknown} */
                metering: "fullSale" | "selfConsumptionSurplus" | "zeroExport";
                pv: {
                    maxKwp: number;
                    stepKwp: number;
                    minKwp?: number;
                };
                costs: {
                    pvPerKwp: number;
                    pvFixed?: number;
                    storagePerKwh?: number;
                    storageFixed?: number;
                    otherFixed?: number;
                };
                weatherFileId?: string;
                /** @enum {unknown} */
                fitTrack?: "staircase" | "accelerated";
                urbanPremium?: boolean;
                holyBackup?: boolean;
                connectionRequestDate?: string;
                firstYear?: number;
                storage?: {
                    maxKwh?: number;
                    stepKwh?: number;
                };
                catalog?: {
                    panelId: string;
                    batteryId?: null | string;
                    priceListId?: null | string;
                    maxDcAcRatio?: number;
                };
                budgetExVat?: number;
                minStorageKwh?: number;
                /** @enum {unknown} */
                objective?: "npvAtHurdle" | "irr" | "totalProfit" | "payback";
                loan?: null | {
                    fraction: number;
                    rate: number;
                    years: number;
                };
            };
            result: null | components["schemas"]["SizingResult"];
            error: null | {
                code: string;
                message: string;
            };
            createdAt: string;
            startedAt: null | string;
            finishedAt: null | string;
        };
        LoadEstimateDto: {
            id: string;
            projectId: string;
            name: string;
            /** @enum {unknown} */
            kind: "inventory" | "bills";
            /** @enum {unknown} */
            origin: "staff" | "portal";
            data: {
                /** @constant */
                kind: "inventory";
                devices: {
                    name: string;
                    /** @enum {unknown} */
                    category: "other" | "office" | "hvac" | "lighting" | "kitchen" | "operations" | "general";
                    quantity: number;
                    dutyFactor: number;
                    schedule: {
                        days: number[];
                        fromHour: number;
                        toHour: number;
                        offOnHolyDays: boolean;
                        months?: number[];
                        hebrewRanges?: {
                            from: {
                                month: number;
                                day: number;
                            };
                            to: {
                                month: number;
                                day: number;
                            };
                        }[];
                    };
                    location?: string;
                    watts?: number;
                    horsepower?: number;
                }[];
                diversity: number;
            } | {
                /** @constant */
                kind: "bills";
                /** @enum {unknown} */
                propertyType: "private_home" | "office" | "school" | "academic" | "yeshiva_dormitory" | "synagogue" | "hotel" | "guest_units" | "retail" | "industrial_day";
                periods: {
                    months: number[];
                    kwh: number;
                }[];
            };
            createdAt: string;
            updatedAt: string;
        };
        LoadProfileDto: {
            id: string;
            projectId: string;
            name: string;
            from: string;
            to: string;
            totalKwh: number;
            coverage: number;
            quality: {
                resolutionMinutes: number;
                meters: {
                    code: string;
                    role: string;
                    readings: number;
                }[];
                warnings: {
                    code: string;
                    message: string;
                    severity: string;
                    params?: {
                        [key: string]: string;
                    };
                }[];
            };
            createdAt: string;
        };
        LoadSource: {
            id: string;
            /** @enum {unknown} */
            type: "meter" | "inventory" | "bills";
            name: string;
            /** @enum {unknown} */
            origin: null | "staff" | "portal";
            annualKwh: number;
            period: null | {
                from: string;
                to: string;
            };
            coverage: number;
            monthlyKwh: (null | number)[];
            weekdayHourly: number[];
            saturdayHourly: number[];
            ratioToPrimary: null | number;
            disagrees: boolean;
        };
        LoadSources: {
            baseYear: number;
            threshold: number;
            primaryId: null | string;
            sources: components["schemas"]["LoadSource"][];
            warnings: {
                source: string;
                code: string;
                message: string;
            }[];
        };
        Me: {
            userId: string;
            tenantId: string;
            roles: ("owner" | "admin" | "sales" | "engineer" | "viewer")[];
            permissions: ("customers:read" | "customers:write" | "projects:read" | "projects:write" | "analysis:run" | "audit:read" | "settings:write" | "proposals:write" | "proposals:approve" | "users:manage" | "catalog:read" | "catalog:write" | "catalog:cost" | "privacy:manage" | "company:export")[];
            subject: string;
        };
        MemberOption: {
            userId: string;
            email: string;
            displayName: null | string;
        };
        MeterFileAnalysis: {
            engineVersion: string;
            regulationPack: {
                id: string;
                version: string;
            };
            metadata: {
                customerName?: string;
                address?: string;
                meterType?: string;
                meterNumber?: string;
            };
            quality: {
                resolutionMinutes: number;
                readingsUsed: number;
                meters: {
                    code: string;
                    label: string;
                    role: string;
                    readings: number;
                    use: string;
                }[];
                coverage: {
                    ratio: number;
                    expectedHours: number;
                };
                warnings: {
                    code: string;
                    message: string;
                    severity: string;
                    details?: {
                        [key: string]: string | number;
                    };
                }[];
            };
            load: {
                startHour: number;
                values: (null | number)[];
            };
            production: null | {
                startHour: number;
                values: (null | number)[];
            };
            aggregates: {
                totalKwh: number;
                totalCostIls: number;
                byMonth: {
                    month: string;
                    kwh: number;
                    peakKwh: number;
                    offPeakKwh: number;
                }[];
                hourOfDayAverage: number[];
            };
            peakDays: {
                /** @enum {unknown} */
                season: "winter" | "summer" | "combined";
                consumption: components["schemas"]["PeakDaySummary"];
                cost: components["schemas"]["PeakDaySummary"];
            }[];
            exceptions: {
                date: string;
                /** @enum {unknown} */
                kind: "calendar" | "statistical";
                kwh: null | number;
                /** @enum {unknown} */
                direction?: "high" | "low";
                reason: string;
            }[];
            yearOverYear: null | {
                previous: {
                    from: string;
                    to: string;
                    kwh: number;
                };
                current: {
                    from: string;
                    to: string;
                    kwh: number;
                };
                changeRatio: null | number;
                valid: boolean;
            };
            provenance: components["schemas"]["Provenance"][];
        };
        OutboxItem: {
            id: string;
            kind: string;
            to: string;
            subject: string;
            /** @enum {unknown} */
            status: "queued" | "sending" | "sent" | "failed";
            attempts: number;
            lastError: null | string;
            createdAt: string;
            sentAt: null | string;
        };
        PeakDaySummary: {
            count: number;
            median: null | number;
            trimmedMean: null | number;
            topMean: null | number;
            bottomMean: null | number;
        };
        PortalProposal: {
            companyName: string;
            branding?: {
                accent: string;
                logoDataUrl: null | string;
            };
            number: string;
            version: number;
            /** @enum {unknown} */
            status: "sent" | "draft" | "pendingApproval" | "approved" | "viewed" | "signed" | "declined" | "superseded";
            validUntil: string;
            expired: boolean;
            html: string;
            documentSha256: string;
            signed: null | {
                name: string;
                at: string;
            };
            /** @enum {unknown} */
            signatureOtp: "email" | "off";
            otpTo: null | string;
        };
        PriceListDto: {
            id: string;
            name: string;
            validFrom: string;
            currency: string;
            current: boolean;
            items: number;
            createdAt: string;
        };
        ProjectDetail: {
            activities: components["schemas"]["ActivityDto"][];
            nextStages: ("installation" | "lead" | "survey" | "analysis" | "design" | "proposal" | "negotiation" | "won" | "lost" | "operation")[];
            id: string;
            /** @enum {unknown} */
            stage: "installation" | "lead" | "survey" | "analysis" | "design" | "proposal" | "negotiation" | "won" | "lost" | "operation";
            customerName?: null | string;
            createdAt: string;
            updatedAt: string;
            customerId: string;
            title: string;
            siteId?: null | string;
            ownerUserId?: null | string;
            expectedValueIls?: null | number;
        };
        ProjectDto: {
            id: string;
            /** @enum {unknown} */
            stage: "installation" | "lead" | "survey" | "analysis" | "design" | "proposal" | "negotiation" | "won" | "lost" | "operation";
            customerName?: null | string;
            createdAt: string;
            updatedAt: string;
            customerId: string;
            title: string;
            siteId?: null | string;
            ownerUserId?: null | string;
            expectedValueIls?: null | number;
        };
        ProposalDetail: {
            projectTitle: null | string;
            customerName: null | string;
            customerEmail: null | string;
            versions: components["schemas"]["ProposalVersionDto"][];
            links: {
                id: string;
                createdAt: string;
                expiresAt: string;
                revokedAt: null | string;
                active: boolean;
            }[];
            events: components["schemas"]["ProposalEventDto"][];
            id: string;
            projectId: string;
            number: string;
            createdAt: string;
            current: components["schemas"]["ProposalVersionDto"];
        };
        ProposalDocument: {
            html: string;
            sha256: string;
            signed: null | {
                name: string;
                at: string;
                documentSha256: string;
            };
        };
        ProposalDto: {
            id: string;
            projectId: string;
            number: string;
            createdAt: string;
            current: components["schemas"]["ProposalVersionDto"];
        };
        ProposalEventDto: {
            id: number;
            kind: string;
            versionId: null | string;
            occurredAt: string;
            actorUserId: null | string;
            ip: null | string;
            userAgent: null | string;
            documentSha256: null | string;
            details: {
                [key: string]: unknown;
            };
        };
        ProposalPricing: {
            lines: {
                description: string;
                amountExVat: number;
            }[];
            subtotalExVat: number;
            discountPct: number;
            discountExVat: number;
            netExVat: number;
            vatRate: number;
            vatIls: number;
            totalInclVat: number;
        };
        ProposalTemplate: {
            id: string;
            name: string;
            accent: string;
            sections: ({
                /** @enum {unknown} */
                showIf?: "estimate" | "holyBackup" | "hasBattery" | "hasDiscount" | "notEstimate";
                /** @constant */
                kind: "cover";
                title: string;
            } | {
                /** @enum {unknown} */
                showIf?: "estimate" | "holyBackup" | "hasBattery" | "hasDiscount" | "notEstimate";
                /** @constant */
                kind: "header";
                title: string;
            } | {
                /** @enum {unknown} */
                showIf?: "estimate" | "holyBackup" | "hasBattery" | "hasDiscount" | "notEstimate";
                /** @constant */
                kind: "text";
                heading?: string;
                body: string;
            } | {
                /** @enum {unknown} */
                showIf?: "estimate" | "holyBackup" | "hasBattery" | "hasDiscount" | "notEstimate";
                /** @constant */
                kind: "system";
                heading: string;
            } | {
                /** @enum {unknown} */
                showIf?: "estimate" | "holyBackup" | "hasBattery" | "hasDiscount" | "notEstimate";
                /** @constant */
                kind: "pricing";
                heading: string;
            } | {
                /** @enum {unknown} */
                showIf?: "estimate" | "holyBackup" | "hasBattery" | "hasDiscount" | "notEstimate";
                /** @constant */
                kind: "assumptions";
                heading: string;
            } | {
                /** @enum {unknown} */
                showIf?: "estimate" | "holyBackup" | "hasBattery" | "hasDiscount" | "notEstimate";
                /** @constant */
                kind: "economics";
                heading: string;
                /** @enum {unknown} */
                detail: "full" | "summary";
            } | {
                /** @enum {unknown} */
                showIf?: "estimate" | "holyBackup" | "hasBattery" | "hasDiscount" | "notEstimate";
                /** @constant */
                kind: "signature";
                heading: string;
                body?: string;
            } | {
                /** @enum {unknown} */
                showIf?: "estimate" | "holyBackup" | "hasBattery" | "hasDiscount" | "notEstimate";
                /** @constant */
                kind: "image";
                /** @enum {unknown} */
                source: "library" | "equipment";
                imageId?: string;
                caption?: string;
                /** @enum {unknown} */
                size?: "full" | "half";
            } | {
                /** @enum {unknown} */
                showIf?: "estimate" | "holyBackup" | "hasBattery" | "hasDiscount" | "notEstimate";
                /** @constant */
                kind: "pageBreak";
            })[];
        };
        ProposalVersionDto: {
            id: string;
            version: number;
            /** @enum {unknown} */
            status: "sent" | "draft" | "pendingApproval" | "approved" | "viewed" | "signed" | "declined" | "superseded";
            designId: string;
            templateId: string;
            validUntil: string;
            expired: boolean;
            htmlSha256: string;
            approvedAt: null | string;
            createdAt: string;
            input: {
                designId: string;
                templateId?: string;
                lineDescriptions?: {
                    pv?: null | string;
                    storage?: null | string;
                    other?: null | string;
                };
                discountPct?: number;
                validityDays?: number;
            };
            pricing: components["schemas"]["ProposalPricing"];
            summary: components["schemas"]["DesignSummary"];
            effectiveDiscountPct: null | number;
        };
        Provenance: {
            family: string;
            validFrom: string;
            validTo: null | string;
            /** @enum {unknown} */
            confidence: "high" | "medium" | "low" | "unverified" | "tenant";
            sources: string[];
            assumedForDate?: string;
        };
        QuickEstimate: {
            /** @constant */
            kind: "estimate";
            annualKwh: number;
            kwpByRoof: number;
            kwpByConsumption: number;
            suggestedKwp: number;
            annualProductionKwh: number;
            annualValueIls: number;
            investmentIls: number;
            simplePaybackYears: null | number;
            /** @enum {unknown} */
            limitedBy: "roof" | "consumption" | "regulation";
            feedInAgorot: number;
        };
        SearchResults: {
            q: string;
            customers: {
                id: string;
                name: string;
                phone: null | string;
                email: null | string;
                locality: null | string;
            }[];
            projects: {
                id: string;
                title: string;
                /** @enum {unknown} */
                stage: "installation" | "lead" | "survey" | "analysis" | "design" | "proposal" | "negotiation" | "won" | "lost" | "operation";
                customerName: string;
            }[];
            proposals: {
                id: string;
                number: string;
                /** @enum {unknown} */
                status: null | "sent" | "draft" | "pendingApproval" | "approved" | "viewed" | "signed" | "declined" | "superseded";
                customerName: string;
            }[];
        };
        SensitivityMetrics: {
            npvIls: number;
            irr: null | number;
            paybackYears: null | number;
        };
        SheetSyncSummary: {
            at: string;
            pulled: {
                [key: string]: {
                    created: number;
                    updated: number;
                };
            };
            pushed: {
                [key: string]: {
                    created: number;
                    updated: number;
                    deleted: number;
                };
            };
            notes: number;
            conflicts: {
                table: string;
                id: string;
                /** @enum {unknown} */
                kept: "sheet" | "here";
            }[];
            skipped: {
                table: string;
                id: string;
                code: string;
                detail?: string;
            }[];
            deletedInSheet: number;
        };
        SignedIn: {
            idToken: string;
            refreshToken: null | string;
            expiresAt: string;
        };
        SiteDto: {
            id: string;
            customerId: string;
            existingKwp: number;
            name: string;
            address?: null | string;
            locality?: null | string;
            lat?: null | number;
            lon?: null | number;
            roofAreaM2?: null | number;
            pvTiltDeg?: null | number;
            pvAzimuthDeg?: null | number;
            connectionAmps?: null | number;
            /** @enum {unknown} */
            connectionPhases?: null | 3 | 1;
            tariffPlan?: null | {
                [key: string]: unknown;
            };
        };
        SizingCandidate: {
            kwp: number;
            storageKwh: number;
            capexExVat: {
                pv: number;
                storage: number;
                other: number;
            };
            investmentIls: number;
            npvIls: number;
            irr: null | number;
            paybackYears: null | number;
            totalProfitIls: number;
            annualPvKwh: number;
            selfConsumptionShare: null | number;
            billSavingsIls: null | number;
            year1IncomeIls: null | number;
            batteryKw: number;
            inverterKva: null | number;
            parts?: null | components["schemas"]["Combination"];
        };
        SizingResult: {
            /** @enum {unknown} */
            objective: "npvAtHurdle" | "irr" | "totalProfit" | "payback";
            hurdleRate: number;
            best: components["schemas"]["SizingCandidate"];
            alternatives: components["schemas"]["SizingCandidate"][];
            rows: components["schemas"]["SizingRow"][];
            pvCandidates: number[];
            storageCandidates: number[];
            rationale: {
                /** @enum {unknown} */
                code: "PV_ONLY_BEST" | "STORAGE_IMPROVES" | "STORAGE_REQUIRED";
                pvOnlyKwp: null | number;
            };
            assumptions: {
                code: string;
                params?: {
                    [key: string]: string | number;
                };
            }[];
            warnings: {
                code: string;
                message: string;
                severity: string;
            }[];
            estimate: boolean;
            engineVersion: string;
            regulationVersion: string;
            catalog?: {
                priceList: null | {
                    id: string;
                    name: string;
                    validFrom: string;
                };
                panel: {
                    id: string;
                    name: string;
                };
                battery: null | {
                    id: string;
                    name: string;
                };
                items: {
                    [key: string]: string;
                };
            };
        };
        SizingRow: {
            kwp: number;
            storageKwh: number;
            capexExVat: number;
            feasible: boolean;
            /** @enum {unknown} */
            reason: null | "EMPTY" | "OVER_LIMIT" | "OVER_BUDGET" | "BELOW_FLOOR" | "NO_TARIFF" | "NO_COMBINATION";
            npvIls: null | number;
            irr: null | number;
            paybackYears: null | number;
            totalProfitIls: null | number;
        };
        SizingRunDto: {
            /** @constant */
            kind: "sizing";
            error: null | {
                code: string;
                message: string;
            };
            id: string;
            projectId: null | string;
            /** @enum {unknown} */
            status: "queued" | "failed" | "running" | "done";
            progress: number;
            createdAt: string;
            startedAt: null | string;
            finishedAt: null | string;
            best: null | components["schemas"]["SizingCandidate"];
        };
        Team: {
            members: components["schemas"]["TeamMember"][];
            invitations: components["schemas"]["InvitationDto"][];
        };
        TeamMember: {
            userId: string;
            email: string;
            displayName: null | string;
            roles: ("owner" | "admin" | "sales" | "engineer" | "viewer")[];
            active: boolean;
            joinedAt: string;
            disabledAt: null | string;
            self: boolean;
            projects: number;
        };
        TemplateList: {
            items: components["schemas"]["TemplateSummary"][];
            defaultId: string;
            mergeFields: string[];
            showIf: ("estimate" | "holyBackup" | "hasBattery" | "hasDiscount" | "notEstimate")[];
        };
        TemplateSummary: {
            id: string;
            name: string;
            sections: number;
            updatedAt: null | string;
            builtIn: boolean;
            isDefault: boolean;
        };
        TouDay: {
            date: string;
            hebrewDate: string;
            currentHour: null | number;
            /** @enum {unknown} */
            season: "winter" | "summer" | "transition";
            /** @enum {unknown} */
            dayType: "weekday" | "friday" | "restDay";
            peakHours: number[];
            specialDays: string[];
        };
        WeatherSummary: {
            place: string;
            lat: number;
            lon: number;
            ghiKwhPerM2: number;
            kwhPerKwp: number;
            tiltDeg: number;
            azimuthDeg: number;
            /** @enum {unknown} */
            orientation: "default" | "site";
            companyYield: number;
        };
        WizardAssumption: {
            /** @enum {unknown} */
            code: "STATE_SKIPPED" | "EXISTING_PV" | "EXISTING_PV_UNKNOWN" | "EXISTING_PV_SKIPPED" | "EXISTING_STORAGE_IGNORED" | "GOALS_SKIPPED" | "METERING" | "PROPERTY_TYPE_SKIPPED" | "PROPERTY_PROFILE_PROXY" | "CONSUMPTION_SKIPPED" | "CONSUMPTION_ESTIMATED" | "SIZE_SKIPPED" | "BILL_TO_KWH" | "TIMING_SKIPPED" | "TIMING_PROFILE" | "SITE_SKIPPED" | "ROOF_FROM_SITE" | "ROOF_TYPE" | "SHADING" | "CONNECTION_SKIPPED" | "CONNECTION_FROM_SITE" | "CONNECTION_OTHER_3_PHASES" | "BACKUP" | "BACKUP_SKIPPED" | "BUDGET" | "BUDGET_SKIPPED" | "LOAN_FULL" | "VAT_SKIPPED" | "COSTS_CATALOG" | "COSTS_MANUAL" | "INVERTER_DC_AC";
            params?: {
                [key: string]: string | number;
            };
        };
        WizardCatalogDto: {
            available: boolean;
            panelId: null | string;
            batteryId: null | string;
            priceListId: null | string;
            panelName: null | string;
            batteryName: null | string;
            priceListName: null | string;
        };
        WizardDto: {
            answers: {
                /** @constant */
                v: 1;
                skipped: ("propertyType" | "consumption" | "costs" | "state" | "existingPv" | "existingStorage" | "backup" | "goals" | "size" | "timing" | "site" | "connection" | "budget" | "vat")[];
                /** @enum {unknown} */
                state?: "pv" | "storage" | "none" | "both";
                existingPv?: {
                    kwp?: number;
                    inverterKva?: number;
                    year?: number;
                    /** @enum {unknown} */
                    arrangement?: "fullSale" | "selfConsumptionSurplus" | "netMetering";
                    panelCount?: number;
                    panelWatts?: number;
                };
                existingStorage?: {
                    usableKwh?: number;
                    powerKw?: number;
                    year?: number;
                };
                goals?: ("bill" | "sale" | "backup" | "shabbat" | "independence")[];
                /** @enum {unknown} */
                propertyType?: "business" | "residential" | "institution" | "agricultural" | "industrial";
                consumption?: {
                    /** @constant */
                    kind: "iec";
                    profileId: string;
                } | {
                    /** @constant */
                    kind: "annual";
                    annualKwh: number;
                } | {
                    /** @constant */
                    kind: "bill";
                    monthlyIls: number;
                    includesVat: boolean;
                } | {
                    /** @constant */
                    kind: "unknown";
                };
                size?: {
                    floorAreaM2?: number;
                    residents?: number;
                };
                /** @enum {unknown} */
                timing?: "shabbat" | "day" | "eveningNight" | "aroundTheClock";
                site?: {
                    areaM2?: number;
                    /** @enum {unknown} */
                    roofType?: "other" | "flat" | "pitched";
                    /** @enum {unknown} */
                    shading?: "none" | "partial" | "heavy";
                };
                connection?: {
                    /** @constant */
                    kind: "3x25";
                } | {
                    /** @constant */
                    kind: "3x40";
                } | {
                    /** @constant */
                    kind: "3x63";
                } | {
                    /** @constant */
                    kind: "other";
                    amps: number;
                } | {
                    /** @constant */
                    kind: "unknown";
                };
                backup?: {
                    criticalKw: number;
                    hours: number;
                };
                budget?: {
                    maxIls: number;
                    includesVat: boolean;
                    loan: null | {
                        rate: number;
                        years: number;
                    };
                };
                /** @enum {unknown} */
                vat?: "yes" | "no";
                /** @enum {unknown} */
                costSource?: "catalog" | "manual";
                costs?: {
                    pvPerKwp: number;
                    storagePerKwh: number;
                    pvFixed: number;
                    storageFixed: number;
                    otherFixed: number;
                };
            };
            assumptions: components["schemas"]["WizardAssumption"][];
            /** @enum {unknown} */
            confidence: "high" | "medium" | "low";
            flags: ("STATE_SKIPPED" | "EXISTING_STORAGE_IGNORED" | "SURVEY_NEEDED" | "CONNECTION_UNKNOWN" | "EXISTING_PV_CONFIRM" | "NO_BACKUP_SIZING" | "SHABBAT_NOTE" | "NO_ROOF_LIMIT")[];
            limits: components["schemas"]["WizardLimits"];
            ready: boolean;
            /** @enum {unknown} */
            missing: null | "COSTS_REQUIRED" | "CATALOG_REQUIRED" | "SIZE_REQUIRED" | "BILL_TARIFF_MISSING" | "PROFILE_REQUIRED" | "NO_PV_SPACE";
            catalog: components["schemas"]["WizardCatalogDto"];
            vatRate: number;
            vatReclaim: boolean;
            lastJobId: null | string;
            profiles: {
                id: string;
                name: string;
            }[];
        };
        WizardLimits: {
            roofKwp: null | number;
            connectionKva: null | number;
            budgetExVat: null | number;
            storageMaxKwh: number;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export type operations = Record<string, never>;
