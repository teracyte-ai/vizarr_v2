# Host bridge

A page that shows the app in an iframe (the host) can change the image in place, without
reloading the frame, and follow the timepoint the user picks. The two pages talk over a
private `MessageChannel`, so they can be on different origins.

The app on its own, not in a frame, takes no part in this.

Protocol name `vizarr-bridge`, version `1`.

## Handshake

| Step        | Sent with                                                  | Message                                                                                              |
| ----------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| app to host | `window.parent.postMessage(msg, "*")` when the app mounts  | `{ protocol: "vizarr-bridge", kind: "ready", version: 1 }`                                           |
| host to app | `iframe.contentWindow.postMessage(msg, appOrigin, [port])` | `{ protocol: "vizarr-bridge", kind: "connect", version: 1 }`, with one end of a new `MessageChannel` |

- **Listen for `ready` before creating the iframe.** It is sent when the app loads, and not
  repeated. A development build sends it twice; answer each one with a new channel.
- The app accepts `connect` only from its parent window, with the same protocol and major
  version. A new `connect` replaces the previous port.
- From `connect` on, everything goes over the port. The app sends a `/source` event at
  once, loading or not, which the host can treat as "connected".
- To accept only some hosts, build the app with `VITE_BRIDGE_ALLOWED_ORIGINS`, a comma
  separated list of origins. Empty accepts any parent, which can then open images and read
  back the source url, load errors and the timepoint.

## Messages

```ts
type Request = {
	kind: 'request';
	id: string;
	method: 'GET' | 'POST';
	path: string;
	body?: Json;
};
type Response = { kind: 'response'; id: string; status: number; body?: Json };
type Event = { kind: 'event'; path: string; body: Json };

// The body of an error response
type ErrorBody = { error: { code: string; message: string } };
```

A request gets one response with the same `id`; ids only need to be unique on the port.
Events get no response. Both sides can serve endpoints.

## Endpoints

| Served by | Endpoint             | Request body          | Success                                         |
| --------- | -------------------- | --------------------- | ----------------------------------------------- |
| app       | `POST /source`       | `SourceRequest`       | `200 { kept, reset }` once the image has loaded |
| app       | `POST /example-data` | `{ message: string }` | `200 { received: string }`                      |
| host      | `POST /example-data` | `{ message: string }` | `200 { received: string }`                      |

`/example-data` is a temporary example of an endpoint in each direction.

### `POST /source`

```ts
type StateMode = 'keep' | 'reset';
type Aspect = 'viewState' | 'channels' | 't' | 'z';

type SourceRequest = {
	url: string; // the OME-Zarr image
	viewState?: StateMode;
	channels?: StateMode;
	t?: StateMode | number;
	z?: StateMode | number;
};
```

The image opens as its file describes it, except where the request keeps something from the
image on screen. An aspect left out means `reset`, so `{ url }` alone is the same as opening
that url for the first time.

- **`viewState: "keep"`** keeps zoom and position when the new image has the same size, and
  otherwise fits the image to the view.
- **`channels: "keep"`** keeps each channel's contrast limits, visibility and color, matched
  by channel name, and the image's opacity. A channel the user removed stays removed, and a
  channel the old image did not have gets the file's settings. All of it is reset when the two
  images share no channel.
- **`t` and `z`** take `"keep"`, `"reset"` or a whole number. `reset` is the file's default
  plane, or 0. A kept or given value outside the new image's range gives 0.
- A `t` or `z` **the user changes while the image is loading** wins over the request, and is
  reported as kept.

The settings are in place when the image first appears. `kept` and `reset` in the response
list what carried over and what did not.

A swap adds no history entry, clears the drill-down trail, sends no `/time` event, and
clears any ROIs. The colormap, and which label layers are on and their opacity, are not
carried over.

A swap to another image also lets go of the label images and tables the app was opened with
(`?label=`, `?anndata=`), and the colors a table gave, as they belong to the image left.

The image a request replaces is let go, so going back to it reads it again. A request for the
image on screen changes its settings without reading it again.

## Events

Sent by the app.

| Path      | Body                                                        | Sent                                                                                                                                            |
| --------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `/source` | `{ url, status: "loading" \| "loaded" \| "error", error? }` | after `connect`, then whenever the url or status changes, whatever started the load (`POST /source`, a drill-down, Back)                        |
| `/time`   | `{ t, tMax }`                                               | only when the user changes the timepoint in the app: the slider, the number input, T with scroll or arrow keys, or going to a saved line or ROI |

`/time` is never sent for a load or a `POST /source`. A host can therefore follow it without
sending the timepoint back.

## Errors

| Status | `error.code`         | When                                                                                 |
| ------ | -------------------- | ------------------------------------------------------------------------------------ |
| 400    | `invalid_body`       | the body does not match                                                              |
| 404    | `unknown_path`       | no endpoint at the path                                                              |
| 405    | `method_not_allowed` | the path has no such method                                                          |
| 409    | `superseded`         | a newer `POST /source` arrived, or the app moved to another image (drill-down, Back) |
| 422    | `source_load_failed` | the image could not be loaded                                                        |
| 500    | `internal`           | the handler failed                                                                   |
| 503    | `not_connected`      | made by the caller: the port is closed. Never sent                                   |
| 504    | `timeout`            | made by the caller: no response in time. Never sent                                  |

Allow `POST /source` as long as a slow load takes; 30 seconds is a reasonable limit. The
image still appears if the caller gives up first.

## Versioning

The version is agreed in the handshake only. A new endpoint or event does not change it: an
older peer answers `404 unknown_path`, and events nobody listens for are ignored. A change to
the meaning or shape of an existing one raises the major version, and a host does not connect
to a version it does not know.
