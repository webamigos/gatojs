export interface GatoDevProcess {
  name: string;
  command: string;
  args?: readonly string[];
  cwd?: string;
  portEnv: string;
  urlEnv: string;
}

export interface GatoDev {
  processes?: readonly GatoDevProcess[];
}
