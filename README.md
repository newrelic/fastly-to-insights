# Fastly to Insights

This is the New Relic blessed way to get your Fastly metrics into Insights, packaged as a Docker container image for ease of use!

In order to use the Fastly to Insights Docker image, you will need an active New Relic account with Insights, an active Fastly account with Read access, a New Relic Insights Insert key and a Fastly API Key. The Docker image can be found [here](https://cloud.docker.com/swarm/newrelic/repository/docker/newrelic/fastly-to-insights/general).

Once reporting starts, a `FastlySample` event will become available to query:

```nrql
FROM FastlySample select *
```

## How to use this image

Before you get started, make sure that you have a [Fastly API Key](https://docs.fastly.com/guides/account-management-and-security/using-api-tokens) and a [New Relic Insert Key](https://docs.newrelic.com/docs/insights/insights-data-sources/custom-data/insert-custom-events-insights-api#register).

The Fastly to Insights image is configured by environment variables. These are mandatory:

* `ACCOUNT_ID`
* `FASTLY_KEY`
* `INSERT_KEY`
* `SERVICES`

`SERVICES` needs to be a string with the ids of the Fastly services you want to see data for in Insights, separated by a space. I know that's not ideal. A limitation of Fastly is that you have to query one service at a time, so I chose to create an array of service ids and loop through them to query Fastly. A limitation of Docker is that you can't pass an array via the command line, so I chose to split a string on "` `". If you have a better idea, I would love to hear it - please contribute!

Additionally, the polling interval (how often realtime metrics are requested from Fastly) can be configured by setting the `POLL_INTERVAL` which, by default, is 1 minute. Fastly's realtime API only returns the most recent 120 seconds, so intervals longer than that lose data.

Metrics are sent as Fastly reports them, except that metrics with invalid attribute names or values that aren't numbers or strings are skipped with a warning on stderr. `miss_histogram` is skipped without a warning: it is a histogram object, which an event can't carry, so it isn't emitted at this time.

Set `OUTPUT` to `stdout` to print each event as a line of JSON on stdout instead of sending it to Insights, for example to try the image locally. `ACCOUNT_ID` and `INSERT_KEY` aren't used in that mode. Progress and error messages go to stderr, so stdout only carries events.

### Example

```shell
$ docker run \
  -e ACCOUNT_ID='yourNewRelicAccountId' \
  -e FASTLY_KEY='yourFastlyKey' \
  -e INSERT_KEY='yourNewRelicInsertKey' \
  -e SERVICES='list of services' \
  newrelic/fastly-to-insights
```

## Contributing

You are welcome to send pull requests to us - however, by doing so you agree that you are granting New Relic a non-exclusive, non-revokable, no-cost license to use the code, algorithms, patents, and ideas in that code in our products if we so choose. You also agree the code is provided as-is and you provide no warranties as to its fitness or correctness for any purpose.

## Developing

### Building and running the image locally

A Makefile is provided which you can use to build and run the fastly to insights integration locally -- `make run` will build and then run the image. You can provide configuration via a `.env` file (`.env.example` provided as an example).

## Releasing

To release a new image, make sure you've created a tag for your release, check it out and then run `make release tag=<your-tag>`. This will build the Docker image and push it to DockerHub.

## More Information

For more information on the Fastly Real-Time Analytics API, look [here](https://docs.fastly.com/api/analytics).

For more information on the New Relic Insights API, look [here](https://docs.newrelic.com/docs/insights/insights-data-sources/custom-data/insert-custom-events-insights-api). 

This project is provided AS-IS WITHOUT WARRANTY OR SUPPORT, although you can report issues and contribute to the project.

## Releasing

Releasing a new version is a three-step process that synchronizes the source code, the container registry, and the public documentation.

### 1. Tag the Code (Git)
Create a permanent bookmark for the specific version in the repository history.

* **Command:** `git tag <tag>` followed by `git push origin <tag>`
* **Example:**
    ```bash
    git tag 2.5.0
    git push origin 2.5.0
    ```

### 2. Build and Push the Image (Docker Hub)
Run the `Makefile` command to build a multi-architecture image (supporting both `amd64` and `arm64`) and push it to the [New Relic Docker Hub](https://hub.docker.com/r/newrelic/fastly-to-insights).

> **Note:** You must be logged into Docker Hub with an account that has write permissions to the `newrelic` organization.

* **Command:** `make release tag=<tag>`
* **Example:**
    ```bash
    make release tag=2.5.0
    ```

### 3. Document the Release (GitHub UI)
While the Docker push handles the "machine" side, you must manually create the "human" announcement on GitHub to update the "Latest" release badge.

1.  Navigate to the [Releases page](https://github.com/newrelic/fastly-to-insights/releases).
2.  Click **Draft a new release**.
3.  Click **Choose a tag** and select the tag you just pushed (e.g., `2.5.0`).
4.  Title the release with the version number (e.g., `2.5.0`).
5.  Provide a concise summary of changes, such as security patches, bug fixes, or new features.
6.  Click **Publish release**.