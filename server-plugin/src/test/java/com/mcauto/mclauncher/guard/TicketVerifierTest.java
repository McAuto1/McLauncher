package com.mcauto.mclauncher.guard;

import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class TicketVerifierTest {
	// Known-good signature for secret "test-secret" (cross-checked against Node's crypto).
	static final String SIG = "c612dda3e4ded207ab054ae846827158c3105b3bec4b09629691ff73103abc05";
	static final String UUID = "01234567-89ab-cdef-0123-456789abcdef";
	static final long ISSUED = 1764633600L;
	static final String JAR_A = "fcbba93cdddf717dcd35238370f1798ebb7dae46";
	static final String JAR_B = "4f40bc46085c8bb7316c45f7890ba5cc26f08b1d";

	final TicketVerifier v = new TicketVerifier("test-secret", 12 * 3600, "2026.12.1",
		Set.of("mclauncher-companion", "fabric-api"), () -> Set.of(JAR_A, JAR_B));

	static String msg(String sig, String mods, String jars, String packs, String agents) {
		return "{\"ticket\":{\"v\":1,\"uuid\":\"0123456789abcdef0123456789abcdef\",\"issued\":" + ISSUED
			+ ",\"modpack\":\"2026.12.1\",\"sig\":\"" + sig + "\"},\"mods\":[" + mods + "],\"jars\":[" + jars
			+ "],\"packs\":[" + packs + "],\"agents\":[" + agents + "]}";
	}

	static final String GOOD_MODS = "\"mclauncher-companion@1.0.0\",\"fabric-api@0.168.0+26.3\"";
	static final String GOOD_JARS = "{\"id\":\"fabric-api\",\"sha1\":\"" + JAR_A + "\"},{\"id\":\"mclauncher-companion\",\"sha1\":\"" + JAR_B + "\"}";
	static final String GOOD_PACKS = "\"vanilla\",\"fabric\"";

	static String good() { return msg(SIG, GOOD_MODS, GOOD_JARS, GOOD_PACKS, ""); }

	@Test void signatureMatchesKnownVector() {
		assertEquals(SIG, TicketVerifier.sign("test-secret", "1|0123456789abcdef0123456789abcdef|" + ISSUED + "|2026.12.1"));
	}

	@Test void acceptsGoodClient() {
		assertEquals(TicketVerifier.Status.OK, v.verify(good(), UUID, ISSUED + 60).status());
	}

	@Test void noAttachRequiredWhenOn() {
		TicketVerifier strict = new TicketVerifier("test-secret", 12 * 3600, "2026.12.1",
			Set.of("mclauncher-companion", "fabric-api"), () -> Set.of(JAR_A, JAR_B)).requireNoAttach(true);
		assertEquals(TicketVerifier.Status.BAD_CLIENT, strict.verify(good(), UUID, ISSUED + 60).status());
		String off = good().replaceFirst("}$", ",\"noAttach\":false}");
		assertEquals(TicketVerifier.Status.BAD_CLIENT, strict.verify(off, UUID, ISSUED + 60).status());
		String on = good().replaceFirst("}$", ",\"noAttach\":true}");
		assertEquals(TicketVerifier.Status.OK, strict.verify(on, UUID, ISSUED + 60).status());
	}

	@Test void rejectsWrongSignature() {
		String bad = SIG.substring(0, 63) + "0";
		assertEquals(TicketVerifier.Status.BAD_TICKET, v.verify(msg(bad, GOOD_MODS, GOOD_JARS, GOOD_PACKS, ""), UUID, ISSUED + 60).status());
	}

	@Test void rejectsOtherPlayer() {
		assertEquals(TicketVerifier.Status.BAD_TICKET, v.verify(good(), "ffffffff-89ab-cdef-0123-456789abcdef", ISSUED + 60).status());
	}

	@Test void rejectsOldTicket() {
		assertEquals(TicketVerifier.Status.BAD_TICKET, v.verify(good(), UUID, ISSUED + 13 * 3600).status());
	}

	@Test void rejectsMissingTicket() {
		assertEquals(TicketVerifier.Status.NO_TICKET, v.verify("{\"mods\":[]}", UUID, ISSUED).status());
	}

	@Test void listsExtraMods() {
		TicketVerifier.Result r = v.verify(msg(SIG, GOOD_MODS + ",\"meteor-client@1.0\"", GOOD_JARS, GOOD_PACKS, ""), UUID, ISSUED + 60);
		assertEquals(TicketVerifier.Status.BAD_MODS, r.status());
		assertEquals(List.of("meteor-client"), r.bad());
	}

	@Test void rejectsChangedJar() {
		String jars = "{\"id\":\"fabric-api\",\"sha1\":\"" + JAR_A + "\"},{\"id\":\"mclauncher-companion\",\"sha1\":\"0000000000000000000000000000000000000000\"}";
		TicketVerifier.Result r = v.verify(msg(SIG, GOOD_MODS, jars, GOOD_PACKS, ""), UUID, ISSUED + 60);
		assertEquals(TicketVerifier.Status.BAD_MODS, r.status());
		assertEquals(List.of("mclauncher-companion (changed file)"), r.bad());
	}

	@Test void rejectsFileResourcePacks() {
		TicketVerifier.Result r = v.verify(msg(SIG, GOOD_MODS, GOOD_JARS, GOOD_PACKS + ",\"file/xray.zip\"", ""), UUID, ISSUED + 60);
		assertEquals(TicketVerifier.Status.BAD_PACKS, r.status());
		assertEquals(List.of("xray.zip"), r.bad());
	}

	@Test void allowsServerPack() {
		assertEquals(TicketVerifier.Status.OK, v.verify(msg(SIG, GOOD_MODS, GOOD_JARS, GOOD_PACKS + ",\"server/1234\"", ""), UUID, ISSUED + 60).status());
	}

	@Test void rejectsJavaAgents() {
		assertEquals(TicketVerifier.Status.BAD_CLIENT, v.verify(msg(SIG, GOOD_MODS, GOOD_JARS, GOOD_PACKS, "\"-javaagent:cheat.jar\""), UUID, ISSUED + 60).status());
	}

	@Test void oldModWithoutReportIsRejected() {
		String old = "{\"ticket\":{\"v\":1,\"uuid\":\"0123456789abcdef0123456789abcdef\",\"issued\":" + ISSUED
			+ ",\"modpack\":\"2026.12.1\",\"sig\":\"" + SIG + "\"},\"mods\":[" + GOOD_MODS + "]}";
		assertEquals(TicketVerifier.Status.BAD_TICKET, v.verify(old, UUID, ISSUED + 60).status());
	}

	@Test void minecraftStringsRoundTrip() {
		byte[] body = "hi".getBytes(StandardCharsets.UTF_8);
		assertEquals("hi", TicketVerifier.readMcString(new byte[] {2, body[0], body[1]}));
		String long300 = "x".repeat(300);
		assertEquals(long300, TicketVerifier.readMcString(TicketVerifier.writeMcString(long300)));
	}
}
