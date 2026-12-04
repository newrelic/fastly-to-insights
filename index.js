// Copyright 2018 New Relic, Inc.  Licensed under the Apache License, version 2.0 (the "License"); you may not use this file except in compliance with the License.  You may obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0  Unless required by applicable law or agreed to in writing, software distributed under the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OF ANY KIND, either express or implied. 
//Copyright 2018 New Relic Inc. All rights reserved.

import { gzipSync } from 'node:zlib';
import fetch from 'node-fetch';

const ACCOUNT_ID = process.env.ACCOUNT_ID
const INSERT_KEY = process.env.INSERT_KEY
const FASTLY_KEY = process.env.FASTLY_KEY
const INSIGHTS_HOST = process.env.INSIGHTS_HOST || "insights-collector.newrelic.com";
const EVENT_TYPE = process.env.EVENT_TYPE || "FastlySample";
// Set OUTPUT=stdout to print events as JSON lines instead of sending them to Insights.
const OUTPUT_TO_STDOUT = process.env.OUTPUT === "stdout";
// Fastly's realtime API only returns the most recent 120 seconds, so the interval has to stay below that to avoid gaps.
const REALTIME_WINDOW_SECONDS = 120;
const POLL_INTERVAL = process.env.POLL_INTERVAL || 60000 // 1 minute.

// A limitation of Fastly is that you have to query one service at a time. I chose to create an array of my service ids, and loop through them.
const LIST_OF_SERVICES = process.env.SERVICES.split(" ");

// Fastly's realtime cursor is per service; sharing one across services skips seconds.
const timestamps = new Map();

const FASTLY_API_HOST = "https://api.fastly.com";
const FASTLY_REALTIME_HOST = "https://rt.fastly.com";

async function fastlyGet(host, path) {
  const response = await fetch(`${host}${path}`, { headers: { "Fastly-Key": FASTLY_KEY } });
  if (!response.ok) {
    throw new Error(`GET ${host}${path} returned ${response.status} ${response.statusText}`);
  }
  return response.json();
}

// Perform an initial poll of the services and then set an interval to poll every minute.
pollServices();
setInterval(pollServices, POLL_INTERVAL)

function pollServices() {
  LIST_OF_SERVICES.map(async (service) => {
    pollFromFastly(service);
  });
}

async function pollFromFastly(service) {
  console.error(`Polling ${service}`);

  try {
    const serviceDetail = await fastlyGet(FASTLY_API_HOST, `/service/${service}`);
    const valuableData = await fastlyGet(
      FASTLY_REALTIME_HOST,
      `/v1/channel/${service}/ts/${timestamps.get(service) ?? 0}`
    );

    if (valuableData.Error) {
      console.error('error in stats', valuableData.Error)
    } else {
      const previous = timestamps.get(service);
      if (previous && valuableData.Timestamp - previous > REALTIME_WINDOW_SECONDS) {
        console.error(`gap in stats for ${service}: ${valuableData.Timestamp - previous}s since last poll exceeds the ${REALTIME_WINDOW_SECONDS}s Fastly realtime window`);
      }
      timestamps.set(service, valuableData.Timestamp)
      valuableData.Data.map((data) => {
        batchAndSend(data.datacenter, { id: service, name: serviceDetail.name }, data.recorded);
      })
    }

  } catch (error) {
    console.error('error fetching stats', error)
  }
}

const MAX_ATTRIBUTES_PER_EVENT = 255;
const VALID_ATTRIBUTE_NAME = /^[A-Za-z0-9_]{1,255}$/;
// Known to be unsupported, so skipped without a warning: histogram-valued metrics can't be event attributes.
const UNSUPPORTED_METRICS = new Set(["miss_histogram"]);
const EVENT_FIELDS = ["eventType", "service_id", "service_name", "timestamp", "datacenter"];

// Metrics are passed through as Fastly sends them, so warn about anything Insights
// would reject or mangle, once per distinct problem rather than once per event.
// The set of problems seen is capped so a stream of ever-changing bad names can't grow it forever.
const MAX_REMEMBERED_WARNINGS = 1000;
const warned = new Set();
function warnOnce(id, message) {
  const key = id.slice(0, 100);
  if (warned.has(key)) {
    return;
  }
  if (warned.size < MAX_REMEMBERED_WARNINGS) {
    warned.add(key);
    console.error(message);
  } else if (warned.size === MAX_REMEMBERED_WARNINGS) {
    warned.add("suppressing");
    console.error(`more than ${MAX_REMEMBERED_WARNINGS} distinct metric problems seen; suppressing further warnings`);
  }
}

function usableMetrics(metrics) {
  const usable = {};
  for (const [name, value] of Object.entries(metrics)) {
    if (UNSUPPORTED_METRICS.has(name)) {
      continue;
    }
    if (!VALID_ATTRIBUTE_NAME.test(name)) {
      warnOnce(`name:${name}`, `ignoring metric with invalid attribute name ${JSON.stringify(name)}`);
    } else if (typeof value !== "number" && typeof value !== "string") {
      warnOnce(`type:${name}`, `ignoring metric ${name} with unsupported ${value === null ? "null" : typeof value} value`);
    } else {
      if (EVENT_FIELDS.includes(name)) {
        warnOnce(`reserved:${name}`, `metric ${name} has the same name as an event field and is overridden by it`);
      }
      usable[name] = value;
    }
  }
  return usable;
}

async function batchAndSend(aggregate, service, recorded) {
  const events = []
  for (const [datacenter, metrics] of Object.entries(aggregate)) {
    const event = {
      // Metrics come first so the event fields below win if Fastly ever sends a metric with the same name.
      ...usableMetrics(metrics),
      "eventType": EVENT_TYPE,
      "service_id": service.id,
      "service_name": service.name,
      // The second Fastly recorded the metrics; prefer over an ambiguous at-ingest timestamp
      "timestamp": recorded,
      datacenter,
    };
    const attributeCount = Object.keys(event).length;
    if (attributeCount > MAX_ATTRIBUTES_PER_EVENT) {
      warnOnce(`count:${service.id}`, `events for ${service.id} have ${attributeCount} attributes, over the Insights limit of ${MAX_ATTRIBUTES_PER_EVENT}`);
    }
    events.push(event);
  }

  if (OUTPUT_TO_STDOUT) {
    events.forEach((event) => console.log(JSON.stringify(event)));
  } else if (events.length > 0) {
    await sendToInsights(events);
  }
}

async function sendToInsights(events) {
  let insights_url = `https://${INSIGHTS_HOST}/v1/accounts/${ACCOUNT_ID}/events`;
  try {
    const body = gzipSync(JSON.stringify(events));
    fetch(insights_url, {
      method: "POST",
      headers: {
        'Content-Type': 'application/json',
        'Content-Encoding': 'gzip',
        "X-Insert-Key": INSERT_KEY
      },
      body
    });
  } catch (error) {
    console.error('error posting to insights', error);
  }
}
