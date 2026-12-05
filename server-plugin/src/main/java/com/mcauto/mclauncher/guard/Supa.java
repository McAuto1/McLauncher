package com.mcauto.mclauncher.guard;

import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

/** Calls McLauncher's Supabase database functions that work with the bridge secret (never an admin key). */
final class Supa {
	private final HttpClient http;
	private final String url;
	private final String key;
	final String secret;

	Supa(HttpClient http, String url, String key, String secret) {
		this.http = http;
		this.url = url.endsWith("/") ? url.substring(0, url.length() - 1) : url;
		this.key = key;
		this.secret = secret;
	}

	boolean ready() { return !secret.isBlank() && !url.isBlank(); }

	/** POST /rest/v1/rpc/fn with the secret added to the body. Blocking: call it off the main thread. */
	JsonElement rpc(String fn, JsonObject body) throws Exception {
		body.addProperty("secret", secret);
		HttpRequest req = HttpRequest.newBuilder(URI.create(url + "/rest/v1/rpc/" + fn))
			.timeout(Duration.ofSeconds(8))
			.header("apikey", key)
			.header("Content-Type", "application/json")
			.POST(HttpRequest.BodyPublishers.ofString(body.toString()))
			.build();
		HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
		if (res.statusCode() / 100 != 2) throw new IllegalStateException("HTTP " + res.statusCode() + " " + res.body());
		String text = res.body();
		return text == null || text.isBlank() ? JsonNull.INSTANCE : JsonParser.parseString(text);
	}
}
