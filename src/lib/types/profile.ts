import type { CoreFieldName } from './schema';

export type DetailMode =
  | 'auto'
  | 'background-tab'
  | 'spawned-tab'
  | 'spa-route'
  | 'modal'
  | 'postback';

export type DetailFieldOverrides = Partial<Record<CoreFieldName, string>>;

export interface SiteProfile {
  id: string;
  name: string;
  enabled: boolean;
  hostname: string;
  pathPattern: string;
  itemSelector: string;
  triggerSelector?: string;
  nextSelector?: string;
  totalPagesSelector?: string;
  detailMode: DetailMode;
  detailRootSelector?: string;
  fieldOverrides: DetailFieldOverrides;
  updatedAt: string;
}
