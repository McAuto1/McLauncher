package com.mcauto.mclauncher;

import com.mojang.blaze3d.vertex.PoseStack;
import net.minecraft.client.model.player.PlayerModel;
import net.minecraft.client.renderer.SubmitNodeCollector;
import net.minecraft.client.renderer.entity.RenderLayerParent;
import net.minecraft.client.renderer.entity.layers.RenderLayer;
import net.minecraft.client.renderer.entity.state.AvatarRenderState;
import net.minecraft.client.renderer.rendertype.RenderTypes;
import net.minecraft.client.renderer.texture.OverlayTexture;

/** Draws a McLauncher hat on the player's head. Hidden when they wear a helmet or are invisible. */
public class HatLayer extends RenderLayer<AvatarRenderState, PlayerModel> {
	public HatLayer(RenderLayerParent<AvatarRenderState, PlayerModel> parent) {
		super(parent);
	}

	@Override
	public void submit(PoseStack pose, SubmitNodeCollector out, int light, AvatarRenderState state, float yRot, float xRot) {
		if (state.isInvisible || !state.headEquipment.isEmpty()) return;
		Cosmetics.Hat hat = Cosmetics.hatFor(state.id);
		if (hat == null) return;
		pose.pushPose();
		getParentModel().root().translateAndRotate(pose);
		getParentModel().translateToHead(pose);
		out.submitModelPart(hat.part(), pose, RenderTypes.entityCutout(hat.texture()), light, OverlayTexture.NO_OVERLAY, null);
		pose.popPose();
	}
}
