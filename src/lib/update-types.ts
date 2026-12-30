export type UpdateState = {
  version: string;
  next?: string;
  phase: "idle" | "checking" | "current" | "downloading" | "ready" | "manual" | "error" | "unsupported";
  automatic: boolean;
  systemInstaller?: boolean;
};

export interface UpdateHost {
  read(): Promise<UpdateState>;
  check(): Promise<void>;
  enable(value: boolean): Promise<void>;
  showPackage(): Promise<void>;
  subscribe(notify: (state: UpdateState) => void): () => void;
}
