import path from "node:path";
import { defineServerPlugin } from "@everunfold/plugin-sdk/server";
import {
  json,
  MirrorError,
  mutation,
  requireIdentity,
  requireNoBody,
  uploadMetadata,
  validKey,
} from "./protocol";
import { sendMedia } from "./response";
import { mediaStore } from "./store";

const directoryKey = "EVERUNFOLD_MEDIA_MIRROR_DIRECTORY";
const prefixKey = "EVERUNFOLD_MEDIA_MIRROR_PUBLIC_PREFIX";
const tokenKey = "EVERUNFOLD_MEDIA_MIRROR_TOKEN";
const peersKey = "EVERUNFOLD_MEDIA_MIRROR_ALLOWED_PEERS";

export default defineServerPlugin(
  async ({
    root,
    configuration,
    environment,
    readEnvironment,
    readNodePolicy,
    validatePublicPrefix,
    routes,
    write,
  }) => {
    const configuredDirectory = environment[directoryKey] ?? "";
    const token = environment[tokenKey] ?? "";
    const allowedPeerIps = (environment[peersKey] ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    const nodeId = configuration.frontendNodeId;
    const epoch = configuration.settings.sourceEpoch;
    if (!configuration.plugins.internalListener)
      throw new Error(
        "Media mirror requires application.plugins.internal_listener",
      );
    const directory = path.resolve(configuredDirectory);
    const publicDirectory = path.join(root, "public");
    const isWithin = (parent: string, child: string) =>
      child === parent || child.startsWith(parent + path.sep);
    if (
      !path.isAbsolute(configuredDirectory) ||
      directory === path.parse(directory).root ||
      isWithin(directory, root) ||
      isWithin(publicDirectory, directory) ||
      isWithin(path.join(root, ".next"), directory)
    )
      throw new Error(
        "Configure a dedicated EVERUNFOLD_MEDIA_MIRROR_DIRECTORY",
      );
    if (!epoch || !nodeId || token.length < 32 || !allowedPeerIps.length)
      throw new Error(
        "Media mirror requires a node, source epoch, token and allowed peers",
      );

    const initialPrefix = environment[prefixKey]?.trim() || undefined;
    if (initialPrefix) validatePublicPrefix(initialPrefix);
    let checkedAt = 0;
    let publicPrefix = initialPrefix;
    let active = true;
    function currentEnvironment(refresh = false) {
      if (refresh || Date.now() >= checkedAt + 1000) {
        checkedAt = Date.now();
        try {
          const current = readEnvironment();
          active =
            current[directoryKey] === environment[directoryKey] &&
            current[tokenKey] === environment[tokenKey] &&
            current[peersKey] === environment[peersKey];
          publicPrefix = active
            ? current[prefixKey]?.trim() || undefined
            : undefined;
        } catch {
          active = false;
          publicPrefix = undefined;
        }
      }
      return { active, publicPrefix };
    }
    function requireCurrentEnvironment() {
      if (!currentEnvironment(true).active)
        throw new MirrorError(503, "receiver_restart_required");
    }
    const store = await mediaStore(directory, nodeId, epoch, (action) =>
      write(async () => {
        // The deployment may change while a large body is being staged.
        requireCurrentEnvironment();
        return action();
      }),
    );
    let policyExpiresAt = 0;
    let policyPrefix: Promise<string | null> | undefined;
    function currentPolicyPrefix() {
      if (!policyPrefix || Date.now() >= policyExpiresAt) {
        policyExpiresAt = Date.now() + 1000;
        policyPrefix = readNodePolicy().then(
          (policy) => policy?.media_mirror_public_prefix ?? null,
        );
      }
      return policyPrefix;
    }
    routes.register({
      methods: ["PUT", "PATCH", "DELETE"],
      path: "/internal/plugins/core.media-mirror/v1/objects/*object_key",
      listener: "internal",
      internalAuth: { allowedPeerIps, token },
      async handler({ request, response, params, url }) {
        try {
          requireCurrentEnvironment();
          requireIdentity(request, nodeId, epoch);
          if (url.search) throw new MirrorError(400, "invalid_query");
          const change = mutation(request, params.object_key);
          const upload =
            request.method === "PUT" ? uploadMetadata(request) : undefined;
          if (!upload) requireNoBody(request);
          const outcome = await store.mutate(request, change, upload);
          json(response, 200, {
            event_id: change.eventId,
            revision: change.revision,
            outcome,
          });
        } catch (error) {
          if (response.destroyed) return;
          request.resume();
          if (!(error instanceof MirrorError)) throw error;
          json(response, error.status, { error: error.code });
        }
      },
    });

    routes.register({
      methods: ["GET", "HEAD"],
      path: "/*object_key",
      publicPrefix: async () => {
        const config = currentEnvironment();
        if (!config.active) return;
        return (await currentPolicyPrefix()) ?? config.publicPrefix;
      },
      async handler({ request, response, params }) {
        const key = params.object_key;
        const file = validKey(key) ? await store.read(key) : undefined;
        if (!file) {
          response.writeHead(404, { "Cache-Control": "no-store" }).end();
          return;
        }
        await sendMedia(request, response, file.handle, file.file, file.sha256);
      },
    });
  },
);
