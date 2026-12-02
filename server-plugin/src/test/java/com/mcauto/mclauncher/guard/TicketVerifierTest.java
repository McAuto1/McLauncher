package com.mcauto.mclauncher.guard;

import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class TicketVerifierTest {
	// Signed by the launcher's ticket.ts code (Node crypto) with secret "test-secret".
	static final String SIG = "c612dda3e4ded207ab054ae846827158c3105b3bec4b09629691ff73103abc05";
	static final String UUID = "01234567-89ab-cdef-0123-456789abcdef";
	static final long ISSUED = 1764633600L;

	final TicketVerifier v = new TicketVerifier("test-secret", 12 * 3600, "2026.12.1",
		Set.of("mclauncher-companion", "fabric-api"));

	static String msg(String sig, String mods) {
		return "{\"ticket\":{\"v\":1,\"uuid\":\"0123456789abcdef0123456789abcdef\",\"issued\":" + ISSUED
			+ ",\"modpack\":\"2026.12.1\",\"sig\":\"" + sig + "\"},\"mods\":[" + mods + "]}";
	}

	static final String GOOD_MODS = "\"mclauncher-companion@1.0.0\",\"fabric-api@0.168.0+26.3\"";

	@Test void acceptsLauncherTicket() {
		assertEquals(TicketVerifier.Status.OK, v.verify(msg(SIG, GOOD_MODS), UUID, ISSUED + 60).status());
	}

	@Test void rejectsWrongSignature() {
		String bad = SIG.substring(0, 63) + "0";
		assertEquals(TicketVerifier.Status.BAD_TICKET, v.verify(msg(bad, GOOD_MODS), UUID, ISSUED + 60).status());
	}

	@Test void rejectsOtherPlayer() {
		assertEquals(TicketVerifier.Status.BAD_TICKET,
			v.verify(msg(SIG, GOOD_MODS), "ffffffff-89ab-cdef-0123-456789abcdef", ISSUED + 60).status());
	}

	@Test void rejectsOldTicket() {
		assertEquals(TicketVerifier.Status.BAD_TICKET, v.verify(msg(SIG, GOOD_MODS), UUID, ISSUED + 13 * 3600).status());
	}

	@Test void rejectsMissingTicket() {
		assertEquals(TicketVerifier.Status.NO_TICKET, v.verify("{\"mods\":[]}", UUID, ISSUED).status());
	}

	@Test void listsExtraMods() {
		TicketVerifier.Result r = v.verify(msg(SIG, GOOD_MODS + ",\"meteor-client@1.0\""), UUID, ISSUED + 60);
		assertEquals(TicketVerifier.Status.BAD_MODS, r.status());
		assertEquals(List.of("meteor-client"), r.badMods());
	}

	@Test void readsMinecraftString() {
		byte[] body = "hi".getBytes(StandardCharsets.UTF_8);
		assertEquals("hi", TicketVerifier.readMcString(new byte[] {2, body[0], body[1]}));
	}
}
