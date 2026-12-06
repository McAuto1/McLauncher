package com.mcauto.mclauncher.guard;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class AuditLogTest {
	@Test void hidesSecretsAndSeed() {
		assertEquals("rcon.password= •••", AuditLog.mask("rcon.password=hunter2"));
		assertEquals("level-seed= •••", AuditLog.mask("level-seed=12345"));
		assertEquals("ticket-secret: •••", AuditLog.mask("ticket-secret: abc"));
		assertEquals("difficulty=hard", AuditLog.mask("difficulty=hard"));
	}

	@Test void hidesCoordinatesButKeepsAmounts() {
		assertEquals("Steve …", AuditLog.hideCoordsForTest("Steve 1200 64 -3400"));
		assertEquals("Steve …", AuditLog.hideCoordsForTest("Steve ~ ~10 ~"));
		assertEquals("Steve diamond 64", AuditLog.hideCoordsForTest("Steve diamond 64"));
		assertEquals("@e[x=…,y=…,z=…,distance=..5]", AuditLog.hideCoords("kill", "@e[x=100,y=64,z=-20,distance=..5]"));
		assertEquals("@s Pos […]", AuditLog.hideCoords("data", "@s Pos [1.5d, 64.0d, -3.25d]"));
		assertEquals("center …", AuditLog.hideCoords("worldborder", "center 1500 -200"));
		assertEquals("give Steve speed 30 2", "give " + AuditLog.hideCoords("effect", "Steve speed 30 2"));
	}

	@Test void reportsSettingChanges() {
		var before = AuditLog.states(Map.of("server.properties", "difficulty=easy\npvp=true\nrcon.password=a\n"));
		var after = AuditLog.states(Map.of("server.properties", "difficulty=hard\npvp=true\nrcon.password=b\n"));
		List<String[]> d = AuditLog.diff(before, after);
		assertEquals(1, d.size());
		assertTrue(d.get(0)[0].contains("difficulty=hard"), d.get(0)[0]);
		assertFalse(String.join(" ", d.get(0)).contains("=b"), "password must stay hidden");
		assertTrue(d.get(0)[1].contains("difficulty=easy"), d.get(0)[1]);
	}

	@Test void reportsPluginsAndOps() {
		var before = AuditLog.states(Map.of("plugins/Grim.jar", "x", "plugins/Old.jar", "y", "ops.json", "[{\"name\":\"A\"}]"));
		var after = AuditLog.states(Map.of("plugins/Grim.jar", "x", "plugins/New.jar", "z", "ops.json", "[{\"name\":\"A\"},{\"name\":\"B\"}]"));
		List<String[]> d = AuditLog.diff(before, after);
		assertEquals(2, d.size());
		assertEquals("Plugins changed: added New.jar. removed Old.jar.", d.get(0)[0]);
		assertEquals("Operators changed: added B.", d.get(1)[0]);
	}

	@Test void noChangeNoReport() {
		var s = AuditLog.states(Map.of("bukkit.yml", "a: 1"));
		assertTrue(AuditLog.diff(s, AuditLog.states(Map.of("bukkit.yml", "a: 1"))).isEmpty());
	}
}
