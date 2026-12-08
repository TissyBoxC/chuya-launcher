import type { StatusProvider } from "./services/server-status";
import type { YggdrasilProvider } from "./services/yggdrasil";
import type { YggdrasilConnectProvider } from "./services/yggdrasil-connect";

export interface AppServices {
  yggdrasil: YggdrasilProvider;
  yggdrasilConnect: YggdrasilConnectProvider;
  serverStatus: StatusProvider;
}
