FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /out/api ./cmd/api

FROM python:3.13-alpine
RUN apk add --no-cache ca-certificates
WORKDIR /app
# the AI helper (Python), started by the API itself
COPY ai/requirements.txt /app/ai/requirements.txt
RUN pip install --no-cache-dir -r /app/ai/requirements.txt
COPY ai /app/ai
COPY --from=build /out/api /app/api
RUN mkdir -p /app/uploads
ENV PORT=8080
EXPOSE 8080
CMD ["/app/api"]
