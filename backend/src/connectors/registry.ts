import { ValidationError } from '../core/errors';
import { AdzunaConnector } from './adzuna';
import { ArbeitnowConnector } from './arbeitnow';
import { AshbyConnector } from './ashby';
import { type JobConnector } from './base';
import { GreenhouseConnector } from './greenhouse';
import { HimalayasConnector } from './himalayas';
import { InfoparkConnector } from './infopark';
import { JobicyConnector } from './jobicy';
import { LeverConnector } from './lever';
import { RemotiveConnector } from './remotive';
import { TechnoparkConnector } from './technopark';
import { UrlImporterConnector } from './urlImporter';

const CONNECTORS: Record<string, JobConnector> = {
  greenhouse: new GreenhouseConnector(),
  lever: new LeverConnector(),
  ashby: new AshbyConnector(),
  adzuna: new AdzunaConnector(),
  remotive: new RemotiveConnector(),
  arbeitnow: new ArbeitnowConnector(),
  himalayas: new HimalayasConnector(),
  jobicy: new JobicyConnector(),
  technopark: new TechnoparkConnector(),
  infopark: new InfoparkConnector(),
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
      type: 'adzuna',
      name: 'Adzuna Jobs API',
      requiresCredentials: true,
      configFields: ['country', 'appId (env)', 'appKey (env)'],
    },
    {
      type: 'remotive',
      name: 'Remotive Remote Tech Jobs API',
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
      type: 'url_import',
      name: 'User-Provided Job URLs',
      requiresCredentials: false,
      configFields: ['urls'],
    },
  ];
}
