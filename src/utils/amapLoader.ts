import { apiMapConfig } from '../services/api';

export interface AMapOverlay {
  setMap?: (map: AMapInstance | null) => void;
}

export interface AMapMarkerInstance extends AMapOverlay {
  on: (event: string, handler: () => void) => void;
  setzIndex?: (zIndex: number) => void;
}

export interface AMapBounds {
  getNorthEast: () => { getLat: () => number; getLng: () => number };
  getSouthWest: () => { getLat: () => number; getLng: () => number };
}

export interface AMapInstance {
  add: (overlays: AMapOverlay | AMapOverlay[]) => void;
  remove: (overlays: AMapOverlay | AMapOverlay[]) => void;
  clearMap: () => void;
  setCenter: (lnglat: [number, number], immediately?: boolean) => void;
  setZoom: (zoom: number, immediately?: boolean) => void;
  setZoomAndCenter?: (zoom: number, lnglat: [number, number], immediately?: boolean) => void;
  getZoom?: () => number;
  getBounds?: () => AMapBounds | null;
  on?: (event: string, handler: () => void) => void;
  off?: (event: string, handler: () => void) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  setFitView: (
    overlays?: AMapOverlay[] | null,
    immediately?: boolean,
    avoid?: [number, number, number, number],
    maxZoom?: number
  ) => void;
  resize: () => void;
  destroy: () => void;
}

export interface AMapNamespace {
  Map: new (
    container: HTMLElement,
    options: {
      viewMode?: '2D' | '3D';
      zoom?: number;
      center?: [number, number];
      mapStyle?: string;
      showLabel?: boolean;
      resizeEnable?: boolean;
      dragEnable?: boolean;
      zoomEnable?: boolean;
    }
  ) => AMapInstance;
  Marker: new (options: {
    position: [number, number];
    content: HTMLElement | string;
    anchor?: string;
    offset?: unknown;
    zIndex?: number;
    title?: string;
  }) => AMapMarkerInstance;
  Polyline: new (options: {
    path: Array<[number, number]>;
    strokeColor: string;
    strokeWeight: number;
    strokeOpacity?: number;
    strokeStyle?: 'solid' | 'dashed';
    strokeDasharray?: number[];
    lineJoin?: 'miter' | 'round' | 'bevel';
    lineCap?: 'butt' | 'round' | 'square';
    showDir?: boolean;
    zIndex?: number;
  }) => AMapOverlay;
}

declare global {
  interface Window {
    _AMapSecurityConfig?: {
      serviceHost?: string;
      securityJsCode?: string;
    };
    AMap?: AMapNamespace;
  }
}

let amapLoadPromise: Promise<AMapNamespace> | null = null;

export function loadAmapSdk(): Promise<AMapNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('仅支持浏览器环境加载地图'));
  }
  if (window.AMap) {
    return Promise.resolve(window.AMap);
  }
  if (amapLoadPromise) {
    return amapLoadPromise;
  }

  amapLoadPromise = (async () => {
    const config = await apiMapConfig();
    if (!config.mapEnabled || !config.amapJsKey) {
      throw new Error('地图服务暂未开启，可先查看文字路线指引或打开外部地图导航');
    }

    // Configure official reverse-proxy security host BEFORE injecting AMap script
    const hostPath = config.serviceHostPath.startsWith('/')
      ? config.serviceHostPath
      : `/${config.serviceHostPath}`;
    window._AMapSecurityConfig = {
      serviceHost: `${window.location.origin}${hostPath}`,
    };

    const existing = document.querySelector<HTMLScriptElement>('script[data-amap-sdk="2.0"]');
    if (existing && window.AMap) {
      return window.AMap;
    }

    return await new Promise<AMapNamespace>((resolve, reject) => {
      const timeoutId = window.setTimeout(() => {
        reject(new Error('地图底图加载超时，请稍后重试或使用下方外部导航'));
      }, 12000);

      const script = existing ?? document.createElement('script');
      script.type = 'text/javascript';
      script.async = true;
      script.dataset.amapSdk = '2.0';
      script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(config.amapJsKey!)}`;

      script.onload = () => {
        window.clearTimeout(timeoutId);
        if (window.AMap) {
          resolve(window.AMap);
        } else {
          reject(new Error('高德地图引擎初始化失败'));
        }
      };
      script.onerror = () => {
        window.clearTimeout(timeoutId);
        script.remove();
        reject(new Error('当前网络无法加载高德地图底图，已保留路线文字指引'));
      };

      if (!existing) {
        document.head.appendChild(script);
      }
    });
  })().catch((err) => {
    amapLoadPromise = null;
    throw err;
  });

  return amapLoadPromise;
}
