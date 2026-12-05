package com.mcauto.mclauncher.mixin;

import net.minecraft.client.gui.screens.inventory.AbstractContainerScreen;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.gen.Accessor;

/** Where the inventory panel is, for the stats eye in its top right corner. */
@Mixin(AbstractContainerScreen.class)
public interface AbstractContainerScreenAccessor {
	@Accessor("leftPos") int mclauncher$left();
	@Accessor("topPos") int mclauncher$top();
	@Accessor("imageWidth") int mclauncher$width();
}
