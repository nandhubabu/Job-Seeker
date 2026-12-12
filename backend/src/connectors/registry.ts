import { ValidationError } from '../core/errors';
import { AdzunaConnector } from './adzuna';
import { ArbeitnowConnector } from './arbeitnow';
import { AshbyConnector } from './ashby';
import { type JobConnector } from './base';
import { CyberparkConnector } from './cyberpark';
import { GreenhouseConnector } from './greenhouse';
import { HimalayasConnector } from './himalayas';
import { InfoparkConnector } from './infopark';
import { JobicyConnector } from './jobicy';
import { JoobleConnector } from './jooble';
import { JSearchConnector } from './jsearch';
import { LeverConnector } from './lever';
import { RemoteOKConnector } from './remoteok';
import { RemotiveConnector } from './remotive';
import { SmartRecruitersConnector } from './smartrecruiters';
import { TechnoparkConnector } from './technopark';
import { UrlImporterConnector } from './urlImporter';
import { WeWorkRemotelyConnector } from './weworkremotely';
import { WorkableConnector } from './workable';
import { WorkingNomadsConnector } from './workingnomads';

const CONNECTORS: Record<string, JobConnector> = {
  greenhouse: new GreenhouseConnector(),
  lever: new LeverConnector(),
  ashby: new AshbyConnector(),
  workable: new WorkableConnector(),
  smartrecruiters: new SmartRecruitersConnector(),
  adzuna: new AdzunaConnector(),
  jsearch: new JSearchConnector(),
  jooble: new JoobleConnector(),
  remotive: new RemotiveConnector(),
  remoteok: new RemoteOKConnector(),
  weworkremotely: new WeWorkRemotelyConnector(),
  workingnomads: new WorkingNomadsConnector(),
  arbeitnow: new ArbeitnowConnector(),
  himalayas: new HimalayasConnector(),
  jobicy: new JobicyConnector(),
  technopark: new TechnoparkConnector(),
  infopark: new InfoparkConnector(),
  cyberpark: new CyberparkConnector(),
  url_import: new UrlImporterConnector(),
};

export function getConnector(connectorType: string): JobConnector {
  const connector = CONNECTORS[connectorType.toLowerCase()];
  if (!connector) {
    throw new ValidationError(`Unsupported job connector type '${connectorType}'.`);
  }
  return connector;
}

export function listSupportedConnectorTypes(): Array<{
  type: string;
  name: string;
  requiresCredentials: boolean;
  configFields: string[];
}> {
  return [
    {
      type: 'greenhouse',
      name: 'Greenhouse Job Board API',
      requiresCredentials: false,
      configFields: ['boardToken', 'companyName'],
    },
    {
      type: 'lever',
      name: 'Lever Postings API',
      requiresCredentials: false,
      configFields: ['companySlug', 'companyName'],
    },
    {
      type: 'ashby',
      name: 'Ashby Public Job Board API',
      requiresCredentials: false,
      configFields: ['boardName', 'companyName'],
    },
    {
      type: 'workable',
      name: 'Workable Public Company Board API',
      requiresCredentials: false,
      configFields: ['accountSlug', 'companyName'],
    },
    {
      type: 'smartrecruiters',
      name: 'SmartRecruiters Company Postings API',
      requiresCredentials: false,
      configFields: ['companyIdentifier', 'companyName'],
    },
    {
      type: 'adzuna',
      name: 'Adzuna Jobs API',
      requiresCredentials: true,
      configFields: ['country', 'appId', 'appKey'],
    },
    {
      type: 'jsearch',
      name: 'JSearch API (LinkedIn, Indeed, Glassdoor, Naukri via RapidAPI)',
      requiresCredentials: true,
      configFields: ['query', 'country', 'apiKey'],
    },
    {
      type: 'jooble',
      name: 'Jooble Multi-Portal Jobs API',
      requiresCredentials: true,
      configFields: ['query', 'location', 'apiKey'],
    },
    {
      type: 'remotive',
      name: 'Remotive Remote Tech Jobs API',
      requiresCredentials: false,
      configFields: ['category', 'limit'],
    },
    {
      type: 'remoteok',
      name: 'RemoteOK Startup & Tech Jobs API',
      requiresCredentials: false,
      configFields: ['limit'],
    },
    {
      type: 'weworkremotely',
      name: 'We Work Remotely Programming RSS',
      requiresCredentials: false,
      configFields: ['feedUrl', 'limit'],
    },
    {
      type: 'workingnomads',
      name: 'Working Nomads Remote Jobs API',
      requiresCredentials: false,
      configFields: ['category', 'limit'],
    },
    {
      type: 'arbeitnow',
      name: 'Arbeitnow Public Job Board API',
      requiresCredentials: false,
      configFields: ['limit'],
    },
    {
      type: 'himalayas',
      name: 'Himalayas Global Remote Jobs API',
      requiresCredentials: false,
      configFields: ['limit'],
    },
    {
      type: 'jobicy',
      name: 'Jobicy Global Remote Dev Jobs API',
      requiresCredentials: false,
      configFields: ['tag', 'limit'],
    },
    {
      type: 'technopark',
      name: 'Technopark Trivandrum Official Jobs',
      requiresCredentials: false,
      configFields: ['search', 'limit'],
    },
    {
      type: 'infopark',
      name: 'Infopark Kochi / Kerala Official Jobs',
      requiresCredentials: false,
      configFields: ['limit'],
    },
    {
      type: 'cyberpark',
      name: 'UL CyberPark Kozhikode Official Jobs',
      requiresCredentials: false,
      configFields: ['limit'],
    },
    {
      type: 'url_import',
      name: 'User-Provided Job URLs',
      requiresCredentials: false,
      configFields: ['urls'],
    },
  ];
}
