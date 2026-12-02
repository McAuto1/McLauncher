package com.mcauto.mclauncher.guard;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;

class StoreTest {
	@Test void pauseKeepsFirstReasonAndSurvivesRestart(@TempDir Path dir) throws Exception {
		Store s = new Store(dir);
		Store.PlayerData d = s.get("32e40bd6-b21a-4e8d-ab0d-5ad26ef822f0", "YesDrip");
		assertTrue(s.pause(d, "mods added", 100));
		assertFalse(s.pause(d, "second reason", 200));
		assertEquals("mods added", d.paused);

		Store again = new Store(dir);
		Store.PlayerData back = again.findByName("yesdrip");
		assertEquals("mods added", back.paused);
		assertEquals(100, back.pausedAt);

		again.unpause(back);
		assertNull(new Store(dir).findByName("YesDrip").paused);
	}
}
