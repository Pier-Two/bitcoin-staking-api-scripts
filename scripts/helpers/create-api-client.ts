import { Api } from "../generated/api";
import { apiBaseUrl, apiKey } from "./config";

export function createApiClient() {
  return new Api({
    baseUrl: apiBaseUrl,
    customFetch: (url, options) =>
      fetch(url, {
        ...options,
        headers: {
          ...options?.headers,
          "api-key": apiKey,
        },
      }),
  });
}
