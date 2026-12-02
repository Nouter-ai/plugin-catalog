# Not in the API yet

This guide teaches what is in `main` today. The work below is planned and has an owner; until it lands, this skill does
not present it as an existing route, command or client. When one of these entries enters `main`, its row leaves this
file and moves into the guide, and the test that mirrors this list fails until it does.

## The body of the model request

The trace events (`span.*`) show the tokens of each model request, not what was sent. The full body of the request
is not in the API yet: `GET /v1/sessions/{sessionId}/llm-calls/{eventId}` is planned with `platform-runtime` as its
owner.

## Message logs

The message logs —the console's view of what each request did, without bodies— come with the same plan, split between
`platform-runtime` and `platform-api`. They are not a separate route in this guide.

## Examples in other languages

Only TypeScript/JavaScript and shell are taught: there is no Python, Go or other SDK. Examples in another language wait
for that SDK, with Devtools (`platform-api`) as the owner.
