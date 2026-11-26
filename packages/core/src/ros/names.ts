/** ROS 2 name rules: node names, namespaces, and resolving relative, absolute and ~ names. */

export class RosNameError extends Error {
  override name = 'RosNameError';
}

const TOKEN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const join = (a: string, b: string) => (a === '/' ? `/${b}` : `${a}/${b}`);

export function validateNodeName(name: string): void {
  if (!TOKEN.test(name)) {
    throw new RosNameError(`Invalid node name "${name}": use letters, digits and _, not starting with a digit`);
  }
}

export function normalizeNamespace(ns: string | undefined): string {
  if (!ns || ns === '/') return '/';
  const abs = ns.startsWith('/') ? ns : `/${ns}`;
  if (abs.endsWith('/') || abs.slice(1).split('/').some((t) => !TOKEN.test(t))) {
    throw new RosNameError(`Invalid namespace "${ns}"`);
  }
  return abs;
}

export function resolveName(name: string, namespace: string, nodeName: string): string {
  const ns = normalizeNamespace(namespace);
  let full: string;
  if (name === '~') full = join(ns, nodeName);
  else if (name.startsWith('~/')) full = join(join(ns, nodeName), name.slice(2));
  else if (name.startsWith('/')) full = name;
  else full = join(ns, name);
  if (full.length < 2 || full.endsWith('/') || full.slice(1).split('/').some((t) => !TOKEN.test(t))) {
    throw new RosNameError(`Invalid name "${name}": use letters, digits, _ and /, with no empty parts`);
  }
  return full;
}

export function fullyQualifiedNode(namespace: string, name: string): string {
  return join(normalizeNamespace(namespace), name);
}

export function isHidden(name: string): boolean {
  return name.split('/').some((t) => t.startsWith('_'));
}
