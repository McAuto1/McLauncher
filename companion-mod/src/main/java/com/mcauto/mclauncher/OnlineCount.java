package com.mcauto.mclauncher;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;

/**
 * How many players are on La Gran Serie, for the title screen button. Asks the server the same way the
 * multiplayer list does (status ping), in the background, at most every 10 seconds while someone looks.
 */
final class OnlineCount {
	/** Players online; -1 = server off or unreachable; -2 = not asked yet. */
	private static volatile int online = -2;
	private static volatile long askedAt;
	private static volatile boolean busy;

	private OnlineCount() {}

	static int get(String address) {
		long now = System.currentTimeMillis();
		if (!busy && now - askedAt > 10_000) {
			busy = true;
			askedAt = now;
			Thread.ofVirtual().name("mclauncher-online").start(() -> {
				try {
					online = ping(address);
				} catch (Exception e) {
					online = -1;
				} finally {
					busy = false;
				}
			});
		}
		return online;
	}

	private static int ping(String address) throws IOException {
		String host = address;
		int port = 25565;
		int colon = address.lastIndexOf(':');
		if (colon > 0 && address.indexOf(':') == colon) {
			host = address.substring(0, colon);
			port = Integer.parseInt(address.substring(colon + 1));
		}
		try (Socket s = new Socket()) {
			s.connect(new InetSocketAddress(host, port), 3000);
			s.setSoTimeout(3000);
			DataOutputStream out = new DataOutputStream(s.getOutputStream());
			DataInputStream in = new DataInputStream(s.getInputStream());

			ByteArrayOutputStream hs = new ByteArrayOutputStream();
			DataOutputStream h = new DataOutputStream(hs);
			writeVarInt(h, 0x00);            // handshake
			writeVarInt(h, -1);              // protocol: "just asking for the status"
			byte[] hb = host.getBytes(StandardCharsets.UTF_8);
			writeVarInt(h, hb.length);
			h.write(hb);
			h.writeShort(port);
			writeVarInt(h, 1);               // next: status
			writeVarInt(out, hs.size());
			out.write(hs.toByteArray());
			out.write(new byte[] {1, 0x00}); // status request
			out.flush();

			readVarInt(in);                  // packet length
			if (readVarInt(in) != 0x00) throw new IOException("Not a status reply");
			int len = readVarInt(in);
			if (len < 0 || len > 1 << 20) throw new IOException("Bad status size");
			byte[] json = new byte[len];
			in.readFully(json);
			JsonObject o = JsonParser.parseString(new String(json, StandardCharsets.UTF_8)).getAsJsonObject();
			return o.getAsJsonObject("players").get("online").getAsInt();
		}
	}

	private static void writeVarInt(DataOutputStream out, int v) throws IOException {
		while ((v & ~0x7F) != 0) {
			out.writeByte((v & 0x7F) | 0x80);
			v >>>= 7;
		}
		out.writeByte(v);
	}

	private static int readVarInt(DataInputStream in) throws IOException {
		int v = 0;
		for (int i = 0; i < 5; i++) {
			int b = in.readUnsignedByte();
			v |= (b & 0x7F) << (7 * i);
			if ((b & 0x80) == 0) return v;
		}
		throw new IOException("VarInt too long");
	}
}
