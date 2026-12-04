import { createContext, useContext, type ReactNode } from 'react';
import { createApi, type Api } from './api.ts';
import { resizeToJpegDataUrl } from './image.ts';

export interface Services {
  api: Api;
  resize: (file: File) => Promise<string>;
}

const defaultServices: Services = { api: createApi(), resize: (file) => resizeToJpegDataUrl(file) };
const ServicesContext = createContext<Services>(defaultServices);

/** Lets tests swap the network and canvas code for fakes. */
export function ServicesProvider({ value, children }: { value: Partial<Services>; children: ReactNode }) {
  return <ServicesContext.Provider value={{ ...defaultServices, ...value }}>{children}</ServicesContext.Provider>;
}

export function useServices(): Services {
  return useContext(ServicesContext);
}
