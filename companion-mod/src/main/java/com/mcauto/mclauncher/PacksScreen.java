package com.mcauto.mclauncher;

import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.CycleButton;
import net.minecraft.client.gui.components.MultiLineTextWidget;
import net.minecraft.client.gui.layouts.HeaderAndFooterLayout;
import net.minecraft.client.gui.layouts.LinearLayout;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.CommonComponents;
import net.minecraft.network.chat.Component;
import net.minecraft.server.packs.repository.PackRepository;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Replaces Minecraft's resource pack screen: only La Gran Serie's allowed packs, each one on or off.
 * No pack folder button and no drag and drop, so nothing else can get in from here.
 */
public final class PacksScreen extends Screen {
	private final Screen parent;
	private final HeaderAndFooterLayout layout = new HeaderAndFooterLayout(this);
	/** Pack id → on. Kept across resizes. */
	private final Map<String, Boolean> chosen = new LinkedHashMap<>();
	private List<AllowedPacks.Pack> packs;

	public PacksScreen(Screen parent) {
		super(Component.translatable("mclauncher.packs.title"));
		this.parent = parent;
	}

	@Override
	protected void init() {
		PackRepository repo = minecraft.getResourcePackRepository();
		if (packs == null) {
			repo.reload();
			packs = new ArrayList<>();
			for (AllowedPacks.Pack p : AllowedPacks.verified()) {
				if (!repo.isAvailable(p.id())) continue;
				packs.add(p);
				chosen.put(p.id(), repo.getSelectedIds().contains(p.id()));
			}
		}
		layout.addTitleHeader(title, font);
		LinearLayout col = layout.addToContents(LinearLayout.vertical().spacing(6));
		if (packs.isEmpty()) {
			col.addChild(new MultiLineTextWidget(Component.translatable("mclauncher.packs.none"), font).setMaxWidth(300).setCentered(true));
		}
		for (AllowedPacks.Pack p : packs) {
			col.addChild(CycleButton.onOffBuilder(chosen.get(p.id()))
				.create(0, 0, 260, 20, Component.literal(p.name()), (b, on) -> chosen.put(p.id(), on)));
		}
		col.addChild(new MultiLineTextWidget(Component.translatable("mclauncher.packs.note").withColor(0xA0A0A0), font)
			.setMaxWidth(300).setCentered(true));
		layout.addToFooter(Button.builder(CommonComponents.GUI_DONE, b -> onClose()).width(200).build());
		layout.visitWidgets(this::addRenderableWidget);
		repositionElements();
	}

	@Override
	protected void repositionElements() {
		layout.arrangeElements();
	}

	@Override
	public void onClose() {
		apply();
		minecraft.gui.setScreen(parent);
	}

	/** Built-in packs stay as they are; file packs become exactly the allowed ones that are on. */
	private void apply() {
		PackRepository repo = minecraft.getResourcePackRepository();
		List<String> before = new ArrayList<>(repo.getSelectedIds());
		List<String> next = new ArrayList<>();
		for (String id : before) if (!id.startsWith("file/")) next.add(id);
		for (Map.Entry<String, Boolean> e : chosen.entrySet()) if (e.getValue()) next.add(e.getKey());
		if (next.equals(before)) return;
		repo.setSelected(next);
		minecraft.options.updateResourcePacks(repo);
	}
}
