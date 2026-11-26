/**
 * Maintainer script, run by hand (not at build time): downloads the ROS 2
 * Lyrical interface packages the app ships, plus the themes' own interfaces,
 * and copies their .msg/.srv/.action files into vendor/ros-interfaces/.
 * Needs `curl` and `tar` on PATH, and `gh` (logged in) for the theme repos.
 *   node scripts/fetch-ros-interfaces.mjs
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * tag: a release tag (public, via codeload); ref: a commit fetched with `gh`
 * (the theme repos; one is private). dir: the folder holding the packages.
 */
export const SOURCES = [
  { repo: 'ros2/common_interfaces', tag: '5.9.3', license: 'Apache-2.0', packages: ['std_msgs', 'geometry_msgs', 'sensor_msgs', 'nav_msgs', 'trajectory_msgs', 'std_srvs', 'diagnostic_msgs'] },
  { repo: 'ros2/rcl_interfaces', tag: '2.4.5', license: 'Apache-2.0', packages: ['builtin_interfaces', 'rcl_interfaces', 'action_msgs', 'rosgraph_msgs'] },
  { repo: 'ros2/unique_identifier_msgs', tag: '2.8.1', license: 'Apache-2.0', packages: ['unique_identifier_msgs'], root: true },
  { repo: 'ros-controls/control_msgs', tag: '6.10.0', license: 'Apache-2.0', packages: ['control_msgs'] },
  { repo: 'ros2/example_interfaces', tag: '0.14.1', license: 'Apache-2.0', packages: ['example_interfaces'], root: true },
  // Hola the Explorer: the services its participant code calls (same commit as playground/robots/hola/PROVENANCE.md).
  // Task 3's hb_source (Hola-the-Explorer_2627) is added on the task3 branch.
  { repo: 'eYantra-Robotics-Competition/eYRC_26-27_Hola-The-Explorer', ref: '171e59076b0d0d6ffaedbf797531235ade845641', license: 'e-Yantra, IIT Bombay, all rights reserved (served here with the owner\'s authorization)', dir: 'Software/workspace/src', packages: ['shape_interface'] },
];

const out = join(process.cwd(), 'vendor', 'ros-interfaces');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'ros-ifaces-'));
try {
  for (const { repo, tag, ref, dir: sub, packages, root } of SOURCES) {
    const archive = join(tmp, `${repo.replace('/', '_')}.tgz`);
    if (tag) execFileSync('curl', ['-sSfL', '-o', archive, `https://codeload.github.com/${repo}/tar.gz/refs/tags/${tag}`]);
    else writeFileSync(archive, execFileSync('gh', ['api', `repos/${repo}/tarball/${ref}`], { maxBuffer: 1 << 30 }));
    const dir = join(tmp, repo.replace('/', '_'));
    mkdirSync(dir);
    execFileSync('tar', ['xzf', archive, '-C', dir, '--strip-components=1']);
    for (const pkg of packages) {
      const src = root ? dir : join(dir, sub ?? '', pkg);
      for (const kind of ['msg', 'srv', 'action']) {
        if (existsSync(join(src, kind))) cpSync(join(src, kind), join(out, pkg, kind), { recursive: true });
      }
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

const lines = [
  '# Vendored ROS 2 interface definitions',
  '',
  'Copied unmodified (only the msg/, srv/ and action/ folders) by',
  '`node scripts/fetch-ros-interfaces.mjs` from these ROS 2 Lyrical releases',
  'and theme repositories (the theme interfaces with the project owner\'s',
  'authorization). Each keeps its authors\' license.',
  '',
  '| Repository | Tag or commit | License | Packages |',
  '|---|---|---|---|',
  ...SOURCES.map((s) => `| https://github.com/${s.repo} | ${s.tag ?? s.ref.slice(0, 12)} | ${s.license} | ${s.packages.join(', ')} |`),
  '',
];
writeFileSync(join(out, 'PROVENANCE.md'), lines.join('\n'));
console.log(`[fetch-ros-interfaces] wrote ${out}`);
