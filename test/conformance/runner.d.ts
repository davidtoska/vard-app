declare module "vard-format/conformance/runner.js" {
  export const APPS: string[];
  export function loadApp(app: string, file: "app" | "suite"): Record<string, any>;
  export function runSuite(options: {
    app: string;
    url: string;
    only?: string;
  }): Promise<{ app: string; id: string; spec: string; problem: string | null }[]>;
}
