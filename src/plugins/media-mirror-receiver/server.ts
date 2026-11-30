import path from "node:path";
import { defineServerPlugin } from "@everunfold/plugin-sdk/server";
import {
  json,
  MirrorError,
  mutation,
  requireNoBody,
  uploadMetadata,
  validKey,
} from "./protocol";
import { sendMedia } from "./response";
import { mediaStore } from "./store";

const directoryKey = "EVERUNFOLD_MEDIA_MIRROR_DIRECTORY";
const prefixKey = "EVERUNFOLD_MEDIA_MIRROR_PUBLIC_PREFIX";

export default defineServerPlugin(
  async ({
    root,
    configuration,
    environment,
    readEnvironment,
    readPluginSettings,
    readCurrentPluginSettings,
    readNodePolicy,
    validatePublicPrefix,
    routes,
    write,
  }) => {
    const nodeId = configuration.frontendNodeId;
    const epoch = configuration.settings.sourceEpoch;
    if (!epoch || !nodeId)
      throw new Error("Media mirror requires a paired node");
    const configuredDirectory =
      environment[directoryKey] ??
      path.resolve(
        root,
        environment.EVERUNFOLD_DATA_DIR || "var/instance",
        "media-mirror",
        nodeId,
        epoch,
        "uploads",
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

    const options = readPluginSettings();
    const location = options.receive_directory ?? "";
    if (
      typeof location !== "string" ||
      location.length > 160 ||
      (location &&
        location
          .split("/")
          .some(
            (part) =>
              !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(part) ||
              /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(part),
          ))
    )
      throw new Error("Invalid media mirror receive directory");
    const prefixOverride = options.public_prefix;
    if (prefixOverride !== undefined && typeof prefixOverride !== "string")
      throw new Error("Invalid media mirror public prefix");
    if (
      !readCurrentPluginSettings &&
      (location || prefixOverride !== undefined)
    )
      throw new Error(
        "Upgrade the frontend host to apply media mirror options",
      );
    const initialPrefix = environment[prefixKey]?.trim() || undefined;
    const desiredPrefix = prefixOverride ?? initialPrefix;
    if (desiredPrefix) validatePublicPrefix(desiredPrefix);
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
            current.EVERUNFOLD_DATA_DIR === environment.EVERUNFOLD_DATA_DIR;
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
    async function requireCurrentPolicy() {
      if (!readCurrentPluginSettings) return;
      const current = await readCurrentPluginSettings().catch(() => null);
      if (
        !current ||
        (current.receive_directory ?? "") !== location ||
        current.public_prefix !== prefixOverride
      )
        throw new MirrorError(503, "receiver_policy_pending");
    }
    const store = await mediaStore(
      directory,
      nodeId,
      epoch,
      location,
      (action) =>
        write(async () => {
          // Recheck under the same coordinator as policy writes after staging a slow body.
          requireCurrentEnvironment();
          await requireCurrentPolicy();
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
      methods: ["GET"],
      path: "/internal/plugins/core.media-mirror/v1/status",
      listener: "paired",
      async handler({ response, url }) {
        try {
          requireCurrentEnvironment();
          await requireCurrentPolicy();
          json(response, 200, {
            node_id: nodeId,
            source_epoch: epoch,
            ...(url.search === "?view=paths"
              ? {
                  default_receive_directory: directory,
                  effective_receive_directory: store.objectDirectory,
                }
              : {}),
          });
        } catch (error) {
          if (!(error instanceof MirrorError)) throw error;
          json(response, error.status, { error: error.code });
        }
      },
    });
    routes.register({
      methods: ["PUT", "PATCH", "DELETE"],
      path: "/internal/plugins/core.media-mirror/v1/objects/*object_key",
      listener: "paired",
      async handler({ request, response, params, url }) {
        try {
          requireCurrentEnvironment();
          // Compare the sender's binding; the request can never choose a filesystem path.
          const requested =
            request.headersDistinct["x-everunfold-mirror-location"];
          if (
            (requested && requested.length !== 1) ||
            (requested?.[0] ?? "") !== location
          )
            throw new MirrorError(409, "receiver_location_changed");
          await requireCurrentPolicy();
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
        return (
          prefixOverride ?? (await currentPolicyPrefix()) ?? config.publicPrefix
        );
      },
      async handler({ request, response, params }) {
        try {
          await requireCurrentPolicy();
        } catch (error) {
          if (!(error instanceof MirrorError)) throw error;
          response.writeHead(404, { "Cache-Control": "no-store" }).end();
          return;
        }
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
