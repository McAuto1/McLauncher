package com.mcauto.mclauncher.guard;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Random;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class CasesTest {
	static Catalog catalog() throws IOException {
		return new Catalog(Files.readString(Path.of("../modpack/cosmetics/catalog.json")));
	}

	@Test void fourWeeksFromDecemberFourteenth() throws IOException {
		Cases c = new Cases(catalog(), 2026);
		assertEquals(LocalDate.of(2026, 12, 14), c.firstDoor());
		assertEquals(LocalDate.of(2027, 1, 10), c.lastDoor());
		assertTrue(c.isDoor(LocalDate.of(2026, 12, 14)));
		assertTrue(c.isDoor(LocalDate.of(2027, 1, 10)));
		assertFalse(c.isDoor(LocalDate.of(2027, 1, 11)));
		assertFalse(c.isDoor(LocalDate.of(2026, 12, 13)));
	}

	@Test void startAndLengthComeFromConfig() throws IOException {
		Cases c = new Cases(catalog(), 2026, java.time.MonthDay.of(12, 1), 32);
		assertEquals(LocalDate.of(2026, 12, 1), c.firstDoor());
		assertEquals(LocalDate.of(2027, 1, 1), c.lastDoor());
	}

	@Test void bestCaseOnSpecialDaysThenSundayThenSaturday() throws IOException {
		Cases c = new Cases(catalog(), 2026);
		assertEquals("aurora", c.caseForDoor(LocalDate.of(2026, 12, 24)).id());
		assertEquals("aurora", c.caseForDoor(LocalDate.of(2026, 12, 25)).id());
		assertEquals("aurora", c.caseForDoor(LocalDate.of(2026, 12, 31)).id());
		assertEquals("aurora", c.caseForDoor(LocalDate.of(2027, 1, 1)).id());
		assertEquals("star", c.caseForDoor(LocalDate.of(2026, 12, 6)).id());   // Sunday
		assertEquals("frost", c.caseForDoor(LocalDate.of(2026, 12, 5)).id());  // Saturday
		assertEquals("snow", c.caseForDoor(LocalDate.of(2026, 12, 2)).id());   // Wednesday
	}

	@Test void rollsFollowOddsAndSkipDisabledItems() throws IOException {
		Catalog cat = catalog();
		Cases c = new Cases(cat, 2026);
		Random r = new Random(1);
		Map<String, Integer> byRarity = new HashMap<>();
		for (int i = 0; i < 4000; i++) {
			Cases.Roll roll = c.roll(cat.cases.get("aurora"), Set.of(), r);
			assertTrue(roll.item().enabled(), "disabled item dropped: " + roll.item().id());
			byRarity.merge(roll.item().rarity(), 1, Integer::sum);
		}
		assertNull(byRarity.get("common"));
		assertNull(byRarity.get("uncommon"));
		assertTrue(byRarity.get("legendary") > 900 && byRarity.get("legendary") < 1500, byRarity.toString());
	}

	@Test void prefersItemsYouDontOwn() throws IOException {
		Catalog cat = catalog();
		Cases c = new Cases(cat, 2026);
		Set<String> owned = new HashSet<>();
		Random r = new Random(7);
		long enabled = cat.items.values().stream().filter(Catalog.Item::enabled).count();
		for (int i = 0; i < enabled; i++) {
			Cases.Roll roll = c.roll(cat.cases.get("star"), owned, r);
			if (roll.duplicate()) break;
			assertTrue(owned.add(roll.item().id()));
		}
		assertTrue(owned.size() > 10);
	}
}
