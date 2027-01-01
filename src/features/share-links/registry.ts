import {
  featureOf,
  ShareLinkError,
  type ShareTarget,
} from "./define-share-target";

interface ShareTargetsLoader {
  readonly module: string;
  readonly value: {
    readonly load: () => Promise<{
      readonly shareTargets: readonly ShareTarget[];
    }>;
  };
}

async function targetsOf({
  module,
  value,
}: ShareTargetsLoader): Promise<readonly ShareTarget[]> {
  const { shareTargets } = await value.load();
  const foreign = shareTargets.find(({ key }) => featureOf(key) !== module);
  if (foreign !== undefined) {
    throw new ShareLinkError(
      `A share target of ${module} must have a key that starts with "${module}.": ${foreign.key}`,
    );
  }
  return shareTargets;
}

export async function registeredShareTargets(): Promise<
  readonly ShareTarget[]
> {
  // WHY: a file with targets may import code that loads the server registry, so both load on the
  // first read, and not while the file is still loading.
  const registry = await import("@/server-registry.generated");
  const loaders: readonly ShareTargetsLoader[] = registry.moduleShareTargets;
  const targets = (await Promise.all(loaders.map(targetsOf))).flat();
  const keys = targets.map(({ key }) => key);
  const repeated = keys.find((key, index) => keys.indexOf(key) !== index);
  if (repeated !== undefined) {
    throw new ShareLinkError(`Two share targets have the key ${repeated}`);
  }
  return targets;
}

export async function findShareTarget(key: string): Promise<ShareTarget> {
  const targets = await registeredShareTargets();
  const target = targets.find((known) => known.key === key);
  if (target === undefined) {
    throw new ShareLinkError(`No share target has the key ${key}`);
  }
  return target;
}
