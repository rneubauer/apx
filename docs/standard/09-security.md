# APX Part 9 — Security Profile

APDS leaves security to the Distributing Party. APX narrows that to an
interoperable profile without prescribing an identity provider.

## 9.1 Authentication

- Implementations MUST support **OAuth 2.0 client credentials** (RFC 6749).
- The token endpoint is advertised in `/.well-known/apx-configuration`.
- Access tokens SHOULD be JWTs; introspection-based opaque tokens MAY be
  used if the resource server enforces the same claims.
- All APX traffic MUST use HTTPS. The `apx-mtls` conformance class adds
  mutual TLS.

## 9.2 Scopes

Scopes follow `apx.<domain>:<verb>` (full list in the OpenAPI
`securitySchemes`). A request whose token lacks the operation's scope MUST
receive HTTP 403 with problem type
`https://apx-standard.org/problems/insufficient-scope`.

## 9.3 Grants (normative claims)

Two token claims bound a client's world:

- `apx_org` — object `{id, className}` (APDS Reference, className
  `Organisation`): the client's organisation. Implementations MUST attribute
  writes (`recordInfo.creator`, command `requestedBy` defaults) to it.
- `apx_places` — array of HierarchyElement id strings. A grant on an
  element includes its entire subtree (Campus → … → Space).
  **Fail-closed (normative):** a token WITHOUT the claim has NO place
  grant — every place-targeting request fails `insufficient-grant`. An
  all-places grant is EXPLICIT: the single wildcard entry `"*"`. (For a
  control plane that can open gates, misconfiguration must fail toward
  nothing, not everything.) A request targeting a place/device outside the
  grant MUST receive 403 with problem type
  `https://apx-standard.org/problems/insufficient-grant` — even when the
  scope check passes.

Discovery (`GET /v1/discovery`) MUST reflect scopes and grants exactly:
a client can call everything its discovery document lists, and nothing more.

## 9.3a Visibility outside the grant (normative)

Three rules settle what a caller learns about records it may not see:

1. **Place grant.** A request that names a place, lane, device, or a
   resource addressed by id whose owning place lies outside `apx_places`
   receives 403 `insufficient-grant` (§9.3). This is unchanged.
2. **Narrower ownership scopes.** Where a Part confines a credential to
   its own records inside a granted place (a merchant's own validation
   programs, a valet customer's own ticket), a record outside that scope
   is reported as 404 `target-not-found`, exactly as a record that does
   not exist. The answer never confirms another party's record.
3. **Lookups that name no place.** A list or lookup that names no place
   (by plate, phone, card digits, ticket) returns only records at granted
   places. Under an absent or empty grant it returns `200` with an empty
   `data` array, never 403: the request targeted nothing outside the grant,
   and a 403 would reveal that matching records exist. Resources that
   belong to no place (a subscription, a subscription-failure alert) are
   scoped to the caller's `apx_org` instead.

An APX endpoint of a conformance class the server does not claim is 404
`target-not-found`; an endpoint the server does implement but the token's
scopes do not cover is 403 `insufficient-scope` (§9.2). Discovery lists
neither.

## 9.4 Webhook authenticity

- Every webhook delivery MUST be signed: `APX-Signature: v1=<hex>` where
  `<hex>` = HMAC-SHA256(secret, `<APX-Timestamp>` + "." + raw body). The
  secret is used as raw UTF-8 key material and MUST contain at least 32
  bytes of entropy.
- `APX-Timestamp` is RFC 3339; receivers MUST reject deliveries older/newer
  than 5 minutes (replay window).
- Subscription secrets are server-generated (returned exactly once at
  creation) or supplied by reference via the subscription's `secretRef`
  (an identifier into an out-of-band exchange — never the secret value
  itself). Rotation uses a dual-key overlap window (both keys valid until
  the old one is retired); **during the overlap, every delivery MUST carry
  `APX-Key-Id` naming the signing key** so receivers verify against the
  right key instead of trying both. Outside a rotation window the header
  is OPTIONAL. The overlap ends when the subscriber retires the old key
  (`PATCH` with `retireKeyIds`) or 24 hours after the rotation, whichever
  comes first (Part 8 §8.1).

## 9.5 Token issuance

APX does not define a token issuer. Implementations bring their own IdP;
any OAuth2 client-credentials-capable issuer satisfies this Part.

## 9.6 Privacy and data protection

License-plate numbers, plate imagery, and payment records are personal
data in many jurisdictions (e.g. GDPR). APX surfaces that carry them —
Observations/LPR reads (Part 13 §13.3), the
`apx.data.observation.created.v1` stream, plate-keyed lookups, and
payment history — are subject to this clause:

1. **Minimization (normative).** Responses and event payloads MUST NOT
   carry more personal data than the requesting scope needs: full PANs are
   never carried (Part 0 §0.4); plate values appear only under `apx.lpr:*`,
   `apx.tolling:*`, `apx.violations:*`, `apx.accounts:*`, or
   `apx.charging:read`/`:manage` (Part 23) scopes;
   imagery is carried as links, never inline. Passage facts of a read
   (`accessEvent`, `movement`, `plateFace` and the others Part 13
   §13.3a(7) lists) are not personal data and are served under
   `apx.data:read`. `PUT /v1/sessions/{id}/plate` and
   `PUT /v1/lpr/reads/{observation}/plate` (scope `apx.data:write`) echo
   only the plate values the caller supplied and disclose no other
   plate-bearing data (Part 17 §17.5, Part 13 §13.3a(4a)); the read route
   returns the whole read only to a caller that also holds
   `apx.lpr:read`.
2. **Access-controlled imagery (normative).** `imageLink` and any other
   media URL MUST require the same authentication and place grant as the
   API call that produced it. Unauthenticated, long-lived image URLs do
   not conform.
3. **Retention (normative floor and ceiling).** The Part 5 change feed
   requires at least 7 days of history. Implementations MUST define and
   publish (in operator documentation) a retention period for plate reads,
   imagery, and truncated-card payment records, and MUST be able to purge
   them on that schedule. This standard does not set a single ceiling —
   jurisdictions differ — but indefinite retention of plate imagery does
   not conform.
4. **Purpose limitation (normative).** Subscriptions to plate-bearing
   topics require the corresponding read scope; a subscription MUST NOT
   deliver a topic the credential could not read synchronously.
   Implementations MUST refuse such a subscription at creation or update
   with 403 `insufficient-scope`, naming the topic and the missing scope
   in `detail` (Part 8 §8.1).
5. **Truncated-key lookups.** The 8-hour window on `ticketLast4`/
   `cardLast4` lookups (Part 13 §13.2) is a privacy control, not a
   convenience limit; implementations MUST NOT widen it by configuration.
6. **Credential digests (optional).** A server MAY publish, on an
   Observation, Session, AssignedRight, Violation, or PlateListEntry, the
   Level B decoration `apds-ext:apx:credential-digest@1.0`
   (`CredentialDigest`): base64url(HMAC-SHA-256(key, normalized
   identification)) under a key named by `keyId`, visible under
   `apx.data:read`. A consumer that only needs "is this the same plate?"
   — an arrival screen, a list matcher — then matches by digest without
   receiving plates. Keys are distributed by `GET /v1/digest-keys` (scope
   `apx.digest:use`) to clients the operator authorizes; each key states
   the normalization applied before hashing; rotation is by `keyId`,
   with both keys served during an overlap. Keys are scoped to the
   operator organisation: a digest computed by one operator does not
   match another's. A server that publishes digests MUST NOT publish the
   key material under any other scope.
7. **Keys in bodies, not URLs.** Query strings are kept by access logs,
   proxies, gateways, and tracing, outside this clause's minimization.
   Every plate-, card-, or phone-keyed lookup therefore has a form that
   carries the keys in a request body: `POST /v1/lpr/reads:search`,
   `POST /v1/accounts:search`, `POST /v1/payments:search`,
   `POST /v1/violations:search`, and
   `POST /v1/enforcement/eligibility:check`. They answer exactly as the
   corresponding `GET`. Implementations MUST serve the body form of every
   lookup they serve, and a deployment whose calls cross a network
   boundary SHOULD use it.
8. **Per-stay outcomes (normative).** A stay's compliance status (Part
   5 §5.9) and the messages a sign showed for it (Part 26 §26.9) carry
   no plate, but they describe one person's visit. The status is served
   only under `apx.compliance:read` and written only under
   `apx.compliance:write`; a display record never stores the message
   text or the plate, even when the sign showed the plate, and its
   `screenshot` is an access-controlled link (rule 2) that MUST follow
   the retention published for plate imagery (rule 3).

Regulatory compliance (lawful basis, data-subject rights, cross-border
transfer) remains the Distributing Party's responsibility; this clause
defines the interoperable floor the API contract itself enforces.

## 9.7 Integration secrets (normative)

A review of ten remote-assistance platforms found PARCS keys and camera
passwords stored on location and lane records and returned by ordinary
reads. APX closes that door at the contract:

1. No APX response, request body, event payload, change-feed page, or
   decoration MAY carry an integration secret: a PARCS or vendor API key,
   client secret or password; a camera, recorder or device user name and
   password; a SIP password; a webhook signing secret after creation
   (§9.4); a launch signing key or handshake secret (Part 25); or a
   stream address that embeds credentials. The rule applies to every
   member and to any JSON or text nested inside a member.
2. Where a consumer must reach a protected resource, APX names the
   secret, never carries it: a subscription's `secretRef` (§9.4), a
   camera's `credentialRef` (Part 26 §26.3), a device's `credentialRef`
   beside its `accessMethod` (Part 6 §6.9 rule 7), a key's `keyId` (§9.6
   rule 6). A device's optional `networkAddress` (Part 6 §6.9 rule 8) is
   an address, never a credential: it MUST NOT carry user information,
   and a server serves it only in a private, trusted exchange. The
   secret itself is exchanged once, outside APX, at onboarding,
   and the receiver keeps it in its own vault.
3. Every secret APX names is rotatable with an overlap window, as §9.4,
   and the rotation never requires the secret to pass through APX.
4. An implementation that finds a secret in a client's write MUST refuse
   the write with 422 `personal-data-not-permitted` (the problem type
   covers data the request must not carry) and MUST NOT persist or log
   the value.

## 9.8 Launch material and view links (normative)

Two features hand a browser something that works without a token: a
Part 25 launch `url` or signed token, and a Part 26 camera view link.
Both are bearer material and follow the same rules:

1. Single-use, bound to one agent and one subject, and short-lived: a
   launch at most 60 seconds from issue to first use, a view link at
   most 5 minutes. A later use is refused.
2. HTTPS only; never in a query string, a referrer, or a log line. A
   launch token travels in a form POST or the URL fragment; a launch
   `url` and a view link identify their record by at least 128 bits of
   entropy and carry no personal data.
3. Every issue and every use is logged against the agent and the
   `correlationId` of the interaction it served (Part 17 §17.7); a
   consumer MUST NOT reuse or share the link outside that interaction.
4. The session a launch opens ends when the launch closes or expires
   (Part 25 §25.6); a view link stops working at `expiresAt`.
5. Signed launch tokens are JWS with `ES256` or `RS256`; `none` and
   symmetric algorithms are refused; `aud` names the implementation and
   `jti` is unique for at least the token's lifetime.
