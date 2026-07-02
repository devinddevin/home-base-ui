import os from 'node:os'
import path from 'node:path'

export interface Config {
  port: number
  home: string
  homeBase: string
  projectsDir: string
  configDir: string
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const home = os.homedir()
  return {
    port: Number(env.COCKPIT_PORT ?? 4321),
    home,
    homeBase: env.COCKPIT_HOME_BASE ?? path.join(home, 'home-base'),
    projectsDir: env.COCKPIT_PROJECTS_DIR ?? path.join(home, 'projects'),
    configDir: env.COCKPIT_CONFIG_DIR ?? path.join(home, '.config', 'home-base', 'cockpit'),
  }
}

export const CONFIG = loadConfig()
